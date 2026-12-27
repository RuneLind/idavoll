import { describe, expect, test } from "bun:test";
import { LlmCommander } from "../src/llm/commander.ts";
import { sectorOf } from "../src/llm/places.ts";
import { Routes } from "../src/render/routes.ts";
import { CELL, DEFS, type DefId } from "../src/sim/defs.ts";
import { MAX_ORDERS, Sim, type Order, type Unit } from "../src/sim/sim.ts";

const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const REACH = DEFS.mobile_radar.radar, SPAN = 900;
/** Open land across the middle of the map, from west to east, with nobody on it: cliffs and water there are taken away. Both sides have money. */
function field() {
  const s = new Sim(7, [{ name: "A" }, { name: "B" }]), x = 570, z = 1024;
  for (let i = -160; i <= SPAN + 160; i += CELL) for (let j = -400; j <= 400; j += CELL) s.map.blocked[s.nav.cell(x + i, z + j)] = 0;
  s.nav.version++;
  const put = (id: DefId, owner: number, dx: number, dz = 0) => s.spawn(id, owner, x + dx, z + dz, 1);
  const order = (us: Unit[], o: Order, queue = false) => s.issue(0, { c: "order", units: us.map((u) => u.id), order: o, queue });
  const run = (ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { for (const p of s.players) Object.assign(p, { metal: 900, energy: 900 }); s.step(); s.fx.length = 0; each?.(); } };
  const until = (f: () => boolean, max = 3000) => { let i = 0; while (!f() && i++ < max) run(1); return f(); };
  /** One that stands where it is, does no harm, and falls only when it is told to. */
  const post = (id: DefId, dx: number, dz = 0) => { const u = put(id, 1, dx, dz); u.hp = 1e9; u.reload = 1e9; return u; };
  return { s, x, z, put, order, run, until, post };
}

describe("a Vor", () => {
  test("shows what is within its reach, wherever it goes, and nothing further away", () => {
    const t = field(), v = t.put("mobile_radar", 0, 0), near = t.post("tank", REACH - 30), far = t.post("tank", REACH + 200);
    t.run(5);
    expect([near, far].map((u) => [t.s.sees(0, u), t.s.detects(0, u)])).toEqual([[false, true], [false, false]]);
    t.order([v], { t: "move", x: t.x + 230, z: t.z });
    expect([t.until(() => t.s.detects(0, far)), t.s.sees(0, far)]).toEqual([true, false]);
    t.s["hurt"](v, 1e9, 1); t.run(10);
    expect([near, far].map((u) => t.s.detects(0, u))).toEqual([false, false]);
  });

  test("lets a Mjolnir shoot at what nobody sees, as far as it can", () => {
    const { range } = DEFS.artillery.weapon!;
    for (const [with_, hit] of [[true, true], [false, false]] as const) {
      const t = field(), foe = t.post("laser_tower", range - 20); t.put("artillery", 0, 0); if (with_) t.put("mobile_radar", 0, -40);
      const { hp } = foe; t.run(200);
      expect([with_, t.s.sees(0, foe), foe.hp < hp]).toEqual([with_, false, hit]);
    }
  });

  test("told to move it goes there, whoever stands in the way: that is how one gets it out", () => {
    const t = field(); t.post("tank", 300, 50); const v = t.put("mobile_radar", 0, 0);
    t.order([v], { t: "move", x: t.x + SPAN, z: t.z });
    expect(t.until(() => !v.orders.length, 500)).toBe(true); expect(v.x).toBeGreaterThan(t.x + SPAN - 20);
  });

  /** Six Mjolnirs and a Vor `ahead` of them. */
  const siege = (ahead = 0) => { const t = field(), guns = [0, 1, 2, 3, 4, 5].map((i) => t.put("artillery", 0, 0, (i - 2.5) * 20)); return { ...t, guns, v: t.put("mobile_radar", 0, ahead) }; };

  test("with Mjolnirs only, it stays behind them, and they break a bastion that nobody sees", () => {
    for (const ahead of [-60, 0, 60]) for (const how of ["attackMove", "attack"] as const) {
      const t = siege(ahead), foe = t.put("bastion", 1, 400); t.run(5);
      expect(t.order([...t.guns, t.v], how === "attack" ? { t: how, target: foe.id } : { t: how, x: t.x + SPAN, z: t.z })).toBeNull();
      let seen = false; const gone = t.until(() => { seen ||= t.s.sees(0, foe); return foe.dead; }, 900);
      expect([ahead, how, gone, seen, t.v.hp, t.guns.filter((u) => u.dead).length]).toEqual([ahead, how, true, false, t.v.def.hp, 0]);
    }
  });

  test("beside Huskarls that attack it goes behind them when the fight begins, and lives", () => {
    const t = field(), team = [0, 1, 2, 3, 4, 5].map((i) => t.put("tank", 0, 0, (i - 2.5) * 18)), v = t.put("mobile_radar", 0, 30), foes = [-20, 0, 20].map((dz) => t.put("tank", 1, 600, dz));
    t.order([v, ...team], { t: "attackMove", x: t.x + SPAN, z: t.z });
    expect(t.until(() => foes.every((f) => f.dead))).toBe(true);
    expect([v.hp, v.x < Math.min(...team.filter((u) => !u.dead).map((u) => u.x))]).toEqual([v.def.hp, true]);
    expect(t.until(() => !v.orders.length)).toBe(true); expect(v.x).toBeGreaterThan(t.x + SPAN - 60);
  });

  test("keeps behind the one that shoots furthest, also when that is slower, and never walks past it", () => {
    for (const [slow, others] of [["jotun", []], ["heavy_tank", []], ["artillery", ["tank", "tank", "flak"]], ["sniper", ["raider", "tank"]]] as [DefId, DefId[]][]) {
      const t = field(), lead = t.put(slow, 0, 0), rest = others.map((id, i) => t.put(id, 0, 20, 30 * (i + 1))), v = t.put("mobile_radar", 0, -60, -30);
      t.order([v, ...rest, lead], { t: "attackMove", x: t.x + SPAN, z: t.z });
      let most = -Infinity, far = 0; t.until(() => { if (lead.orders.length) { most = Math.max(most, v.x - lead.x); far = Math.max(far, d2(v, lead)); } return !v.orders.length; }, 900);
      expect([slow, most < 0, far < 180, v.orders]).toEqual([slow, true, true, []]); expect(v.x).toBeGreaterThan(t.x + SPAN - 90);
    }
  });

  test("in a fight it stands behind the one that shoots furthest at the ground, seen from the enemy", () => {
    for (const [first, others] of [["artillery", ["tank", "flak"]], ["tank", ["flak"]], ["sniper", ["raider"]], ["jotun", ["tank"]]] as [DefId, DefId[]][]) {
      const t = field(), foe = t.post("bastion", 600), rest = others.map((id, i) => t.put(id, 0, 0, 30 * (i + 1))), lead = t.put(first, 0, 0), v = t.put("mobile_radar", 0, -40);
      t.order([v, ...rest, lead], { t: "attackMove", x: t.x + SPAN, z: t.z }); let least = Infinity; t.run(500, () => { least = Math.min(least, d2(v, foe)); });
      expect([first, d2(v, lead) < 60, d2(v, foe) > d2(lead, foe) + 30, least > lead.def.weapon!.range]).toEqual([first, true, true, true]); // never past it either, with the Skjold that walks on
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { // whichever way it looks itself
      const t = field(), foe = t.post("bastion", 400 + 290 * dx, 290 * dz), gun = t.put("artillery", 0, 400), v = t.put("mobile_radar", 0, 400 + 30 * dx, 30 * dz);
      t.run(5); t.order([gun, v], { t: "attack", target: foe.id }); t.run(100);
      expect([dx, dz, d2(v, foe) > d2(gun, foe) + 30]).toEqual([dx, dz, true]);
    }
  });

  test("does not go round a cliff to get behind them", () => {
    const t = field(), foe = t.post("bastion", 600), gun = t.put("artillery", 0, 300), v = t.put("mobile_radar", 0, 325, 10); let far = 0;
    for (let j = -400; j <= 300; j += CELL) for (const i of [250, 262, 274]) t.s.map.blocked[t.s.nav.cell(t.x + i, t.z + j)] = 1;
    t.s.nav.version++; t.run(5); expect(t.order([gun, v], { t: "attack", target: foe.id })).toBeNull();
    t.run(300, () => { far = Math.max(far, d2(v, gun)); }); expect([gun.orders.length, v.orders.length, far < 60]).toEqual([1, 1, true]);
  });

  test("goes on to the next order when a tower that it remembers fell out of sight", () => {
    const t = siege(), foe = t.put("bastion", 1, 460), scout = t.put("scout", 0, 300); t.until(() => t.s.players[0]!.ghosts.has(foe.id), 20); t.s["hurt"](scout, 1e9, 1); t.run(5);
    const all = [...t.guns, t.v]; t.order(all, { t: "attack", target: foe.id }); t.order(all, { t: "move", x: t.x, z: t.z + 200 }, true);
    expect([t.until(() => foe.dead, 900), t.s.players[0]!.ghosts.has(foe.id)]).toEqual([true, true]);
    expect([t.until(() => all.every((u) => !u.orders.length), 600), t.v.hp]).toEqual([true, t.v.def.hp]); expect(d2(t.v, { x: t.x, z: t.z + 200 })).toBeLessThan(120);
  });

  test("gets there with the others past a tower that it knows of", () => {
    const t = field(), foe = t.post("bastion", 400, 250), scout = t.put("scout", 0, 400, 60); t.run(8); t.s["hurt"](scout, 1e9, 1); t.run(5);
    const tanks = [0, 1, 2, 3].map((i) => t.put("tank", 0, 0, (i - 1.5) * 20 - 20)), v = t.put("mobile_radar", 0, -30, -20);
    t.order([...tanks, v], { t: "attackMove", x: t.x + SPAN, z: t.z - 20 });
    expect([t.s.players[0]!.ghosts.has(foe.id), t.until(() => !v.orders.length, 900)]).toEqual([true, true]); expect(v.x).toBeGreaterThan(t.x + SPAN - 60);
  });

  test("ends its order where it is when those it went with are dead, or were sent somewhere else", () => {
    for (const how of ["dead", "sent away"]) for (const t0 of ["attackMove", "patrol"] as const) {
      const t = field(), tanks = [0, 1].map((i) => t.put("tank", 0, 0, i * 20)), v = t.put("mobile_radar", 0, -40);
      t.order([v, ...tanks], { t: t0, x: t.x + SPAN, z: t.z }); t.run(80); expect([v.orders[0]?.t, v.x > t.x]).toEqual([t0, true]);
      if (how === "dead") for (const u of tanks) t.s["hurt"](u, 1e9, 1); else t.order(tanks, { t: "move", x: t.x, z: t.z + 300 });
      t.run(3); const { x } = v; t.run(100);
      expect([how, t0, v.orders, Math.abs(v.x - x) < 5]).toEqual([how, t0, [], true]);
    }
  });

  test("patrols with the others, for as long as they do", () => {
    const t = field(), tanks = [0, 1].map((i) => t.put("tank", 0, 0, i * 20)), v = t.put("mobile_radar", 0, -40); let turns = 0, was = 1, far = 0;
    t.order([v, ...tanks], { t: "patrol", x: t.x + 400, z: t.z });
    t.run(1200, () => { const way = Math.sign(v.x - v.px); if (way && way !== was) { was = way; turns++; } far = Math.max(far, d2(v, tanks[0]!)); });
    expect([v.orders.length, turns > 3, far < 150]).toEqual([2, true, true]);
    expect(t.until(() => tanks.every((u) => u.x > t.x + 385), 400)).toBe(true); t.s.issue(0, { c: "stop", units: tanks.map((u) => u.id) }); t.run(3);
    expect(v.orders).toEqual([]); // also when they stay where the patrol turns
  });

  test("patrols alone, but does not go to attack without somebody on the ground who can hit it there", () => {
    const t = field(), v = t.put("mobile_radar", 0, 0), jet = t.put("fighter", 0, 0, 40), flak = t.put("flak", 0, 0, 80), there = { x: t.x + 400, z: t.z };
    expect(t.order([v], { t: "attackMove", ...there })).toBe("those units cannot attack");
    expect([t.order([v, jet, flak], { t: "attackMove", ...there }), v.orders, jet.orders.length, flak.orders.length]).toEqual([null, [], 1, 1]);
    expect(t.order([v], { t: "patrol", ...there })).toBeNull(); expect(t.until(() => v.x > t.x + 380, 300)).toBe(true);
  });

  test("does not go alone when the others have no room for the order", () => {
    const t = field(), tanks = [0, 1, 2].map((i) => t.put("tank", 0, 0, 30 * i)), v = t.put("mobile_radar", 0, -40);
    for (let i = 0; i < MAX_ORDERS; i++) t.order(tanks, { t: "move", x: t.x + 10 * i, z: t.z }, true);
    t.order([v, ...tanks], { t: "attackMove", x: t.x + SPAN, z: t.z }, true); expect([v, ...tanks].map((u) => u.orders.length)).toEqual([0, MAX_ORDERS, MAX_ORDERS, MAX_ORDERS]);
  });

  test("stays with the army at the front when a gun that shoots further joins it from home, and goes behind that one once it is there", () => {
    for (const id of ["artillery", "sniper", "jotun"] as const) {
      const t = field(), tanks = [0, 1, 2, 3].map((i) => t.put("tank", 0, 500, 30 * i)), v = t.put("mobile_radar", 0, 460), late = t.put(id, 0, -100); let far = 0;
      t.post("bastion", SPAN); t.order([v, ...tanks, late], { t: "attackMove", x: t.x + SPAN, z: t.z });
      t.run(150, () => { far = Math.max(far, Math.min(...tanks.map((u) => d2(v, u)))); }); expect([id, far < 120]).toEqual([id, true]);
      t.run(400); expect([id, d2(v, late) < 60]).toEqual([id, true]);
    }
    const t = field(), tank = t.put("tank", 0, 500), gun = t.put("artillery", 0, -200), v = t.put("mobile_radar", 0, 160), all = [v, gun, tank]; // the nearest, when both are far away
    t.post("bastion", SPAN); t.order(all, { t: "attackMove", x: t.x + SPAN, z: t.z }); t.run(20); expect(v.x).toBeGreaterThan(t.x + 170);
  });

  test("goes along when the units it is with attack something, but attacks nothing alone. A builder does not go along", () => {
    const t = field(), foe = t.post("raider", 500), v = t.put("mobile_radar", 0, 0), tank = t.put("tank", 0, 30), brokk = t.put("engineer", 0, 0, 40), jet = t.put("bomber", 0, 0, 80); t.put("radar", 0, 300, 40); t.run(5);
    for (const us of [[v], [v, brokk]]) expect(t.order(us, { t: "attack", target: foe.id })).toBe("those units cannot attack");
    expect(t.order([v, tank], { t: "overcharge", target: foe.id })).toBe("those units cannot attack");
    t.order([v, jet], { t: "attack", target: foe.id }); expect([v, jet].map((u) => u.orders.map((o) => o.t))).toEqual([[], ["attack"]]); // it would get there by itself
    t.order([jet], { t: "move", x: t.x, z: t.z });
    expect([v.orders, t.order([v, tank, brokk], { t: "attack", target: foe.id })]).toEqual([[], null]);
    expect([v, tank, brokk].map((u) => u.orders.map((o) => o.t))).toEqual([["attackMove"], ["attack"], []]);
    t.s.issue(1, { c: "order", units: [foe.id], order: { t: "move", x: t.x + 500, z: t.z + 380 } }); // the target walks away, and it stays with the one that goes after it
    t.run(250); expect([tank.orders.length, d2(tank, foe) < 200, d2(v, tank) < 120]).toEqual([1, true, true]);
  });

  test("the way it will take can be shown when the target is only a dot", () => {
    const t = field(), foe = t.post("bastion", 400), others = (["tank", "artillery", "flak", "fighter", "bomber", "commander", "engineer"] as const).map((id, i) => t.put(id, 0, 0, 30 * i)), v = t.put("mobile_radar", 0, -30); t.run(5);
    expect([t.s.sees(0, foe), t.s.detects(0, foe)]).toEqual([false, true]);
    const r = new Routes(t.s); r.budget = 1e9;
    for (const us of [[v], [v, ...others], ...others.map((u) => [v, u])]) for (const all of [true, false]) expect(() => r.plan(0, us, [{ t: "attack", target: foe.id }], all)).not.toThrow();
    const legs = r.plan(0, [v, others[0]!], [{ t: "attack", target: foe.id }], true).legs;
    expect(legs.map((l) => l.t).sort()).toEqual(["attack", "attackMove"]);
  });

  test("follows what it guards", () => {
    const t = field(), v = t.put("mobile_radar", 0, 0), tank = t.put("tank", 0, 60);
    t.order([v], { t: "guard", target: tank.id }); t.order([tank], { t: "move", x: t.x + SPAN, z: t.z });
    expect(t.until(() => !tank.orders.length && d2(v, tank) < 70)).toBe(true);
  });

  test("a model has it in its squads, and can send it somewhere alone", () => {
    const t = field(), v = t.put("mobile_radar", 0, 0), tank = t.put("tank", 0, 40), c = new LlmCommander(t.s, 0), there = sectorOf(t.x + SPAN, t.z, t.s.map.size);
    expect(c.report()).toContain("- reserve: 1 mobile_radar, 1 tank around ");
    c.execute({ plan: "", orders: [{ do: "squad", who: "reserve", what: "eyes", type: "mobile_radar" }, { do: "move", who: "eyes", where: there }] });
    expect([c.failed, v.orders.map((o) => o.t), tank.orders]).toEqual([[], ["move"], []]);
    expect(c.report()).toContain("- eyes: 1 mobile_radar around ");
    c.execute({ plan: "", orders: [{ do: "attack", who: "army", where: there }] });
    expect([v, tank].map((u) => u.orders[0]?.t)).toEqual(["attackMove", "attackMove"]);
    expect((v.orders[0] as { with?: [Unit, Order][] }).with?.map(([u]) => u.id)).toEqual([tank.id]); // so it stays behind the tank
  });
});
