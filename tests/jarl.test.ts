import { describe, expect, test } from "bun:test";
import { check } from "../scripts/check-recording.ts";
import { LlmCommander } from "../src/llm/commander.ts";
import { buildBrief } from "../src/llm/brief.ts";
import type { LlmReply } from "../src/llm/schema.ts";
import { readLog } from "../src/record/log.ts";
import { Recorder } from "../src/record/recorder.ts";
import { lifeOf, tell } from "../src/record/story.ts";
import { DEFS, OVERCHARGE, STRUCTURES, UNIT_CAP, isCommander, isEngineer, starts, type DefId } from "../src/sim/defs.ts";
import { Sim, type Unit } from "../src/sim/sim.ts";
import type { RoleId } from "../src/llm/role.ts";
import { side, type Seated } from "./sides.ts";
import { camp } from "./staff.ts";

const UP = "commander_2", JARL = DEFS.commander, HIGH = DEFS[UP];
const field = () => {
  const s = new Sim(7, [{ name: "a" }, { name: "b" }]), b = s.commander(0)!, foe = s.commander(1)!, me = s.players[0]!;
  /** With all it takes in store. */
  const on = (ticks: number, until = () => false) => { for (let i = 0; i < ticks && !until(); i++) { Object.assign(me, { metal: 900, energy: 900 }); s.step(); } };
  const order = (count = 1, factory = b.id, player = 0) => s.issue(player, { c: "produce", factory, def: UP, count });
  const raise = () => { order(); on(1300, () => b.def === HIGH); expect(b.def).toBe(HIGH); };
  const hurt = (v: Unit, dmg: number, by = 1) => (s as unknown as { hurt(v: Unit, dmg: number, by: number): void }).hurt(v, dmg, by);
  return { s, b, foe, me, on, order, raise, hurt };
};

describe("the upgrade of the Jarl", () => {
  test("takes 125 seconds by itself and what the table says, and he is the same one after it, with the same share of more hit points", () => {
    const { s, b, me, order, hurt } = field(), { id, x, z } = b, spent = { metal: 0, energy: 0 };
    hurt(b, JARL.hp / 4); expect(order()).toBeNull(); s.step();
    let ticks = 0;
    for (; b.def !== HIGH && ticks < 2000; ticks++) { Object.assign(me, { metal: 500, energy: 500 }); s.step(); spent.metal += 500 + me.incM * 0.1 - me.metal; spent.energy += 500 + me.incE * 0.1 - me.energy; }
    expect(Math.abs(ticks - 1250)).toBeLessThan(3);
    expect(Math.abs(spent.metal - HIGH.metal)).toBeLessThan(3); expect(Math.abs(spent.energy - HIGH.energy)).toBeLessThan(20);
    expect([b.id, b.x, b.z, b.hp / HIGH.hp, b.making, b.queue, s.commander(0) === b]).toEqual([id, x, z, 0.75, null, [], true]);
    expect([me.stats.built, me.stats.lost, me.count]).toEqual([1, 0, 1]);
  });

  test("does not keep him from walking, building and shooting", () => {
    const { s, b, on, order } = field(), from = { x: b.x, z: b.z }, to = s.nav.center(s.nav.nearestFree(b.x + (b.x < 1024 ? 160 : -160), b.z));
    order(); s.issue(0, { c: "order", units: [b.id], order: { t: "move", ...to } }); on(80);
    expect([Math.hypot(b.x - from.x, b.z - from.z) > 100, b.making!.progress > 0.05]).toEqual([true, true]);
    const at = s.findPlacement("solar", b.x + 60, b.z)!, was = b.making!.progress; s.issue(0, { c: "order", units: [b.id], order: { t: "build", def: "solar", ...at } }); on(250);
    const solar = s.units.find((u) => u.def.id === "solar" && u.owner === 0); expect([solar?.progress, b.making!.progress > was]).toEqual([1, true]);
    const prey = s.spawn("engineer", 1, b.x + 60, b.z + 60, 1); on(100); expect([prey.dead, b.def.id, !!b.making]).toEqual([true, "commander", true]);
    s.issue(0, { c: "stop", units: [b.id] }); on(3); expect(b.making).not.toBeNull(); // to stand still is not to call it off
  });

  test("goes faster with a builder who helps, also one that only follows him", () => {
    const took = (how?: "repair" | "guard") => { const { s, b, on, order } = field(), e = s.spawn("engineer_2", 0, b.x + 40, b.z + 40, 1); order(); if (how) s.issue(0, { c: "order", units: [e.id], order: { t: how, target: b.id } }); on(2000, () => b.def === HIGH); return s.tick; };
    const alone = took(); for (const how of ["repair", "guard"] as const) expect([how, Math.abs(took(how) / alone - 20 / 35) < 0.02]).toEqual([how, true]); // 20 by itself, 15 from a Sindre
  });

  test("is never his own work, however he goes along with the one who helps him: straight, or over somebody between", () => {
    const took = (his?: "guard" | "repair", helps: "guard" | "repair" = "repair", between = false) => {
      const { s, b, on, order } = field(), e = s.spawn("engineer", 0, b.x + 40, b.z + 40, 1), m = between ? s.spawn("engineer", 0, b.x - 40, b.z + 40, 1) : e, give = (u: Unit, t: "guard" | "repair", v: Unit) => s.issue(0, { c: "order", units: [u.id], order: { t, target: v.id } });
      order(); give(e, helps, b); if (between) give(m, "guard", e); if (his) give(b, his, m);
      let self = 0; on(2000, () => { if (b.job?.id === b.id) self++; return b.def === HIGH; });
      return { ticks: s.tick, self };
    };
    for (const between of [false, true]) { const { ticks } = took(undefined, "repair", between); for (const his of ["guard", "repair"] as const) for (const helps of ["guard", "repair"] as const) { const t = took(his, helps, between); expect([between, his, helps, t.self, Math.abs(t.ticks - ticks) < 20]).toEqual([between, his, helps, 0, true]); } }
  });

  test("does not take those who help him off what he is building: they help the upgrade once that stands, or when he walks away from it", () => {
    for (const leaves of [false, true]) {
      const { s, b, on, order } = field(), us = [40, -40].map((dz) => s.spawn("engineer", 0, b.x + 40, b.z + dz, 1)), at = s.findPlacement("land_factory", b.x + 90, b.z)!, jobs = () => us.map((u) => u.job);
      s.issue(0, { c: "order", units: [b.id], order: { t: "build", def: "land_factory", ...at } }); us.forEach((u, i) => s.issue(0, { c: "order", units: [u.id], order: { t: i ? "guard" : "repair", target: b.id } }));
      on(60); const site = s.units.find((u) => u.def.id === "land_factory" && u.owner === 0)!, both = (kind: string, id: number) => [{ kind, id }, { kind, id }] as unknown; expect(jobs()).toEqual(both("site", site.id) as never);
      order(); on(5); expect([b.making?.def, jobs()]).toEqual([UP, both("site", site.id) as never]);
      if (leaves) s.issue(0, { c: "order", units: [b.id], order: { t: "move", ...s.nav.center(s.nav.nearestFree(b.x - 200, b.z)) } }); else on(1200, () => site.progress >= 1);
      on(leaves ? 150 : 20); expect([leaves, site.progress < 1, b.def.id, jobs()]).toEqual([leaves, leaves, "commander", both("factory", b.id) as never]);
      if (!leaves) { s.issue(0, { c: "produce", factory: site.id, def: "tank", count: 9 }); s.issue(0, { c: "order", units: [b.id], order: { t: "repair", target: site.id } }); on(20); expect([b.job, jobs()]).toEqual([{ kind: "factory", id: site.id }, both("factory", b.id) as never]); } // to help a factory is not to build
    }
  });

  test("gets the whole of the help from units that go round in a ring, whichever of them came first", () => {
    const took = [false, true].map((swap) => {
      const { s, b, on, order } = field(), [p, q] = [40, -40].map((dz) => s.spawn("engineer", 0, b.x + 40, b.z + dz, 1)) as [Unit, Unit], [e, m] = swap ? [q, p] : [p, q], give = (u: Unit, v: Unit, queue = false) => s.issue(0, { c: "order", units: [u.id], order: { t: "guard", target: v.id }, queue });
      s.issue(0, { c: "order", units: [e.id], order: { t: "build", def: "solar", ...s.findPlacement("solar", b.x + 80, b.z)! } }); give(e, b, true); give(m, e); give(b, m); order();
      on(1500, () => s.units.some((u) => u.def.id === "solar" && u.owner === 0 && u.progress >= 1)); on(5);
      let idle = 0; on(2000, () => { if (b.def !== HIGH && [e, m].some((u) => u.job?.kind !== "factory")) idle++; return b.def === HIGH; });
      expect([swap, idle, b.def.id]).toEqual([swap, 0, UP]); return s.tick;
    }) as [number, number];
    expect(Math.abs(took[0] - took[1])).toBeLessThan(10);
  });

  test("can be called off, which gives back what it has cost, and is taken once", () => {
    const { s, b, me, on, order } = field(); order(); on(400);
    const { progress } = b.making!; expect(progress).toBeGreaterThan(0.3);
    expect([order(), b.queue]).toEqual([`${UP} is already on order there`, []]);
    Object.assign(me, { metal: 0, energy: 0 }); expect(order(-1)).toBeNull();
    expect([b.making, me.metal, me.energy]).toEqual([null, HIGH.metal * progress, Math.min(me.capE, HIGH.energy * progress)]);
    on(20); expect([b.def.id, b.making]).toEqual(["commander", null]); void s;
  });

  test("goes on with as many units as a side can have", () => {
    const { s, b, on, order } = field(); for (let i = s.units.length; i <= UNIT_CAP + 1; i++) s.spawn("solar", 0, 1024, 1024, 1);
    s.step(); order(); on(5); expect(b.making?.def).toBe(UP);
  });

  test("is refused to all but one's own Jarl, and nobody who walks takes anything else that goes to a factory", () => {
    const { s, b, foe, order, raise } = field(), no = "not your factory", tank = s.spawn("tank", 0, 1024, 1024, 1), two = s.spawn("engineer_2", 0, 1064, 1024, 1);
    expect([order(1, foe.id), order(1, b.id, 1), order(1, tank.id), order(1, two.id)]).toEqual([no, no, no, no]);
    const all = () => [...(["tank", "commander", "land_factory_2", "mex"] as DefId[]).map((def) => s.issue(0, { c: "produce", factory: b.id, def, count: 1 })), s.issue(0, { c: "repeat", factory: b.id, on: true }), s.issue(0, { c: "rally", factory: b.id, x: 1000, z: 1000 })];
    expect(all()).toEqual(all().map(() => no));
    raise(); expect(all()).toEqual(all().map(() => no));
    expect([order(), b.queue, b.repeat, b.rally]).toEqual([`already a ${UP}`, [], false, null]);
  });
});

describe("a High Jarl", () => {
  test("is a Jarl in all but level, hit points and what he can start: a bastion and a fusion plant too, but no Forge", () => {
    const same = ({ weapon, makes, store, speed, turn, vision, radius, height, cls }: typeof JARL) => ({ weapon, makes, store, speed, turn, vision, radius, height, cls });
    expect(same(HIGH)).toEqual(same(JARL)); expect(HIGH.build!.power).toBe(JARL.build!.power);
    expect([HIGH.hp / JARL.hp > 1.8, HIGH.level]).toEqual([true, 2]);
    expect(STRUCTURES.filter((id) => starts(HIGH, id) !== starts(JARL, id))).toEqual(["bastion", "fusion"]);
    expect(STRUCTURES.filter((id) => !starts(HIGH, id))).toEqual(["forge", "muspel"]);
    expect([JARL, HIGH].map((d) => [isCommander(d), isEngineer(d)])).toEqual([[true, false], [true, false]]);
  });

  test("builds a bastion, and not a Forge", () => {
    const { s, b, on, raise } = field(), tell = (def: DefId) => s.issue(0, { c: "order", units: [b.id], order: { t: "build", def, ...s.findPlacement(def, b.x + 80, b.z)! } });
    expect([tell("bastion"), tell("fusion")]).toEqual(["those units cannot build bastion", "those units cannot build fusion"]);
    raise(); expect([tell("forge"), tell("bastion")]).toEqual(["those units cannot build forge", null]);
    on(500, () => s.units.some((u) => u.def.id === "bastion" && u.progress >= 1)); expect(s.units.find((u) => u.def.id === "bastion")?.progress).toBe(1);
  });

  test("is mended in the same time as a Jarl who has lost the same share, and no faster", () => {
    const mended = (up: boolean) => { const { s, b, on, raise, hurt } = field(); if (up) raise(); const e = s.spawn("engineer", 0, b.x + 40, b.z + 40, 1); hurt(b, b.def.hp / 2); s.issue(0, { c: "order", units: [e.id], order: { t: "repair", target: b.id } }); const from = s.tick; on(5000, () => b.hp >= b.def.hp - 1); return s.tick - from; };
    const one = mended(false), two = mended(true); expect([one > 1000, Math.abs(two - one) < 10]).toEqual([true, true]);
  });

  test("still has the overcharge", () => {
    const { s, b, on, raise } = field(); raise();
    const v = s.spawn("heavy_tank", 1, b.x + 90, b.z, 1), hp = v.hp; expect(s.issue(0, { c: "order", units: [b.id], order: { t: "overcharge", target: v.id } })).toBeNull(); on(2);
    expect(hp - v.hp).toBeGreaterThanOrEqual(OVERCHARGE.damage);
  });

  test("is the one a side must not lose, also halfway to be one: all it has goes down with him, he leaves no wreck, and nothing hurts who has won", () => {
    for (const when of ["halfway", "after"] as const) {
      const { s, b, foe, on, order, raise, hurt } = field(); if (when === "after") raise(); else { order(); on(500); }
      const tank = s.spawn("tank", 0, 1024, 1024, 1); hurt(b, 1e6); s.step();
      expect([when, s.over, s.players[0]!.alive, tank.dead, s.commander(0)]).toEqual([when, { winner: 1 }, false, true, undefined]);
      expect([...s.wrecks.values()].filter((w) => isCommander(w.def))).toEqual([]);
      const { hp } = foe; hurt(foe, 100, 0); expect(foe.hp).toBe(hp);
    }
    const { s, b, foe, raise, hurt } = field(); raise(); hurt(foe, 1e6, 0); s.step(); const { hp } = b; hurt(b, 100); expect([s.over, b.hp]).toEqual([{ winner: 0 }, hp]);
  });

  test("is spared by what blows up beside him, as a Jarl is", () => {
    const { s, b, raise, hurt } = field(); raise(); const plant = s.spawn("fusion", 1, b.x + 60, b.z, 1), { hp } = b; hurt(plant, 1e6, 0); expect(b.hp).toBe(hp);
  });
});

describe("a model", () => {
  const setup = () => { const f = field(), c = new LlmCommander(f.s, 0), say = (...orders: LlmReply["orders"]) => { c.report(); c.execute({ plan: "", orders }); return [...c.failed]; }, line = () => c.report().split("\n").find((l) => l.startsWith("COMMANDER"))!; return { ...f, c, say, line }; };
  test("is told how, and hears in the report how far it is", () => {
    const { s, b, on, say, line } = setup(), brief = buildBrief(s, 0, "");
    expect(brief).toContain(`A finished commander becomes a ${UP} with {"do":"produce","who":"#31","what":"${UP}"}.`); expect(brief).toContain("The commander goes on with all it does during its own");
    expect(line()).toMatch(new RegExp(`^COMMANDER #${b.id} [A-P]\\d+ hp 100%: `));
    expect(say({ do: "produce", who: `#${b.id}`, what: UP })).toEqual([]); expect(line()).toStartWith(`COMMANDER #${b.id} with ${UP} on order `);
    on(630); expect(line()).toMatch(new RegExp(`^COMMANDER #${b.id} becoming ${UP} 50% [A-P]\\d+ hp 100%: `));
    on(700); expect(line()).toMatch(new RegExp(`^COMMANDER #${b.id} ${UP} [A-P]\\d+ hp 100%: `));
  });
  test("can order it by his id, by what he is called or by nothing at all, and call it off", () => {
    for (const who of ["id", "commander", "Jarl", undefined, ""]) {
      const { b, say, on } = setup(), name = who === "id" ? `#${b.id}` : who;
      expect([who, say({ do: "produce", who: name, what: "High Jarl" }), b.queue.length]).toEqual([who, [], 1]); on(5);
      expect([who, say({ do: "cancel", who: name, what: UP }), b.making, b.queue]).toEqual([who, [], null, []]);
    }
  });
  test("reaches him by the same words as before once he is one, and by the new one only then", () => {
    const { b, raise, say } = setup(), goes = (who: string) => { b.orders = []; const no = say({ do: "move", who, where: "H8" }); return b.orders.length ? "goes" : no.join(); };
    expect([goes("commander"), goes("Jarl"), goes(UP)]).toEqual(["goes", "goes", `move by ${UP} at H8: nobody matches "${UP}"`]);
    raise(); for (const who of ["commander", "Jarl", UP, "High Jarl", "idle", `#${b.id}`]) expect([who, goes(who)]).toEqual([who, "goes"]);
    for (const who of ["builders", "army"]) expect([who, goes(who)]).toEqual([who, `move by ${who} at H8: nobody matches "${who}"`]);
    b.orders = []; expect(say({ do: "build", who: "commander", what: "bastion", where: "home" })).toEqual([]); expect(b.orders).toMatchObject([{ t: "build", def: "bastion" }]);
  });
  test("sees how the enemy's is doing", () => {
    const { s, b, raise } = setup(); raise(); s.players[1]!.visible.fill(1);
    expect(new LlmCommander(s, 1).report()).toContain(`[${UP} #${b.id} hp 100%]`);
  });
});

test("the player's order for the upgrade does not take the Jarl from the general who leads him, and a general of his can give it", async () => {
  const c = camp(["economy"]), { sim } = c, jarl = sim.commander(0)!, leads = () => c.staff.whose(jarl);
  await c.on(2); expect(leads()).toBe("Njord");
  sim.issue(0, { c: "produce", factory: jarl.id, def: UP, count: 1 }); await c.on(20); expect([leads(), jarl.making?.def]).toEqual(["Njord", UP]);
  sim.issue(0, { c: "order", units: [jarl.id], order: { t: "move", x: jarl.x + 20, z: jarl.z } }); await c.on(1); expect(leads()).toBe("you"); // but to walk does
  sim.issue(0, { c: "stop", units: [jarl.id] }); await c.on(700); expect([leads(), !!jarl.making]).toEqual(["Njord", true]); // and he goes back when he has nothing to do, upgrade or not
  jarl.making = null; c.models.economy.next.push({ orders: [{ do: "produce", who: `#${jarl.id}`, what: UP }] }); await c.on(140); expect(jarl.making as unknown).toMatchObject({ def: UP });
});

test("a general keeps a High Jarl near home as it does a Jarl, and one that you left far out stays yours", async () => {
  const c = camp(["economy"]), { sim } = c, jarl = sim.commander(0)!; jarl.def = HIGH; await c.on(2);
  c.models.economy.next.push({ orders: [{ do: "move", who: `#${jarl.id}`, where: "I8" }] }); await c.on(260); expect(jarl.orders).toEqual([]); expect(c.models.economy.reports.some((r) => r.text.includes("the Jarl stays within two sectors of home"))).toBe(true);
  c.move(jarl); jarl.x = 1024; jarl.z = 1024; sim.issue(0, { c: "stop", units: [jarl.id] }); await c.on(200); expect(c.staff.whose(jarl)).toBe("you");
});

test("on a side that models lead it is ordered by whoever leads the Jarl, and all of them read how far it is", async () => {
  const NJORD = ["scouting", "war"] as const, sides = [["economy", side()], ["economy", side({ top: false })], ["top", side({ roles: [...NJORD] })]] as const;
  for (const [who, s] of sides) {
    const jarl = s.mine.jarl, all: Seated[] = [...(s.all.top ? ["top" as const] : []), ...s.staff.generals.map((g) => g.role as RoleId)], put = (by: Seated) => s.models[by].next.push({ orders: [{ do: "produce", who: `#${jarl.id}`, what: UP }] });
    await s.on(5); for (const by of all) if (by !== who) put(by);
    await s.on(260); expect([jarl.making, jarl.queue]).toEqual([null, []]);
    for (const by of all) if (by !== who) expect([by, s.models[by].reports.filter((r) => /not yours to order|only your generals give orders|Njord leads it/.test(r.text.split("ORDERS THAT FAILED ")[1]?.split("\n")[0] ?? "")).length]).toEqual([by, 1]);
    put(who); await s.on(260); expect(jarl.making as unknown).toMatchObject({ def: UP });
    for (const by of all) expect([by, s.last(by)]).toEqual([by, expect.stringMatching(new RegExp(`^JARL${by === who ? "" : " \\(not yours to order\\)"} #${jarl.id} becoming ${UP} \\d+% `, "m"))]);
    jarl.making!.progress = 0.9999; await s.on(130); for (const by of all) expect([by, s.last(by)]).toEqual([by, expect.stringMatching(new RegExp(`^JARL.* #${jarl.id} ${UP} [A-P]\\d+ hp`, "m"))]);
    expect(all.filter((by) => s.models[by].reports.some((r) => r.text.includes(`${UP} finished in `)))).toEqual(all);
  }
});

test("a recording of a match with the upgrade is as the match was, and its page tells of it", () => {
  const up = (sim: Sim) => { if (sim.tick === 20) sim.issue(0, { c: "produce", factory: sim.commander(0)!.id, def: UP, count: 1 }); };
  let becomes = 0; const { faults } = check(3, 2600, undefined, (sim) => { up(sim); becomes ||= sim.commander(0)?.def.id === UP ? sim.tick : 0; });
  expect([faults, becomes > 1000]).toEqual([[], true]);

  const { s, b, raise, on, hurt } = field(), rec = new Recorder(s, { version: "test", seed: 7, wait: false, players: [{ name: "a", who: "person", incomeMul: 1 }, { name: "b", who: "person", incomeMul: 1 }] });
  const step = s.step.bind(s); s.step = () => { step(); rec.note(); s.fx = []; };
  raise(); on(20); hurt(b, 1e6); on(20); rec.end("over");
  const story = tell(readLog(new TextDecoder().decode(rec.log.from()))), said = lifeOf(story, b.id).map((e) => e.text).join("\n");
  expect(said).toContain("Began to become High Jarl"); expect(said).toMatch(/Lost to/);
  const { types, sum, stats } = story.tallies[0]!;
  expect([types.get(UP)?.upgraded, types.get(UP)?.lost, sum.finished + sum.upgraded, sum.lost]).toEqual([1, 1, stats!.built, stats!.lost]);
});
