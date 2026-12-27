import { describe, expect, test } from "bun:test";
import { LlmCommander } from "../src/llm/commander.ts";
import { sectorOf } from "../src/llm/places.ts";
import type { LlmOrder } from "../src/llm/schema.ts";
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
    const foe = t.put("tank", 1, 800); t.s.issue(1, { c: "order", units: [foe.id], order: { t: "attackMove", ...there } }); // nor along with an enemy
    expect(t.s.issue(0, { c: "order", units: [v.id], order: { t: "attackMove", ...there }, with: [foe.id] })).toBe("those units cannot attack"); foe.dead = true;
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

  test("does not go back and forth when the way to a gun on the other side of a cliff begins by leading away from it", () => {
    for (const west of [250, 350, 450]) {
      const t = field(); for (let i = 600 - west; i <= 1060; i += CELL / 2) for (const j of [92, 100, 108]) t.s.map.blocked[t.s.nav.cell(t.x + i, t.z + j)] = 1;
      t.s.nav.version++; const foe = t.post("bastion", 600, -100); foe.hp = 1e9;
      const tanks = [560, 590, 620].map((dx) => t.put("tank", 0, dx)), v = t.put("mobile_radar", 0, 600, 40), gun = t.put("artillery", 0, 600, 200); let walked = 0;
      t.run(5); expect([d2(v, gun) < 300, t.order([...tanks, v, gun], { t: "attack", target: foe.id })]).toEqual([true, null]);
      t.run(1200, () => { foe.reload = 1e9; }); t.run(200, () => { foe.reload = 1e9; walked += Math.hypot(v.x - v.px, v.z - v.pz); });
      expect([west, walked < 20, Math.min(...[...tanks, gun].map((u) => d2(v, u))) < 60]).toEqual([west, true, true]);
    }
  });

  test("goes behind a gun that shoots from the side, as far from it as Mjolnirs are from the Huskarls in a fight", () => {
    const t = field(), foe = t.post("bastion", 600), tank = t.put("tank", 0, 480), v = t.put("mobile_radar", 0, 435), gun = t.put("artillery", 0, 482, 276); foe.hp = 1e9; const far = d2(v, gun); t.run(5);
    expect([far > 270, far < 290, t.order([tank, v, gun], { t: "attack", target: foe.id })]).toEqual([true, true, null]); t.run(300, () => { foe.reload = 1e9; }); expect(d2(v, gun)).toBeLessThan(60);
  });

  test("stays with those who have arrived when others are still far behind, but goes along with one of these when that is nearer", () => {
    for (const [id, from, goal] of [["artillery", -100, 900], ["artillery", -100, 760], ["tank", -100, 900], ["tank", 450, 900], ["commander", 450, 900]] as const) {
      const t = field(), tanks = [0, 1, 2, 3].map((i) => t.put("tank", 0, 700, 30 * i - 45)), v = t.put("mobile_radar", 0, 655), late = t.put(id, 0, from); let most = 0, back = 0;
      t.order([...tanks, v, late], { t: "attackMove", x: t.x + goal, z: t.z });
      expect(t.until(() => { most = Math.max(most, v.x); back = Math.max(back, most - v.x); return !v.orders.length; }, 900)).toBe(true);
      expect([id, from, goal, back < 30, v.x > t.x + goal - 100, late.orders.length]).toEqual([id, from, goal, true, true, 1]);
    }
    const t = field(), tanks = [0, 1].map((i) => t.put("tank", 0, 700, 30 * i)), first = t.put("tank", 0, 240), v = t.put("mobile_radar", 0, 200), late = t.put("artillery", 0, -200); let far = 0;
    t.order([...tanks, first, v, late], { t: "attackMove", x: t.x + 760, z: t.z }); t.until(() => tanks.every((u) => !u.orders.length)); t.order([first], { t: "move", x: t.x + 240, z: t.z + 350 });
    expect(d2(v, late)).toBeGreaterThan(320); t.run(80); expect(d2(v, late)).toBeLessThan(150); t.until(() => { far = Math.max(far, d2(v, late)); return !v.orders.length; }, 900); expect([far < 150, v.x > t.x + 660]).toEqual([true, true]);
  });

  describe("counts each of the others by what that one is doing", () => {
    type Field = ReturnType<typeof field>;
    const attack = (t: Field, us: Unit[], dx: number, queue = false) => t.order(us, { t: "attackMove", x: t.x + dx, z: t.z }, queue);
    /** Has it something else to do for a long time? It walks to and fro at the edge of the land, far from the others. */
    const busy = (t: Field, u: Unit, n = 12) => { for (let i = 0; i < n; i++) t.order([u], { t: "move", x: t.x + (i % 2 ? -100 : -10), z: t.z + 330 }, true); };
    const three = (t: Field, dx: number) => [0, 1, 2].map((i) => t.put("tank", 0, dx, 25 * i));

    test("one that got there and went on has arrived: it goes on after that one, and not back to one far behind", () => {
      for (const id of ["artillery", "tank"] as const) for (const from of [-150, -300]) for (const gap of [40, 100]) {
        const t = field(), front = three(t, 300), v = t.put("mobile_radar", 0, 300 - gap), late = t.put(id, 0, from); t.post("bastion", 1050); let most = 0, back = 0;
        attack(t, [...front, v, late], 700); attack(t, [...front, v, late], 1000, true); t.run(290, () => { most = Math.max(most, v.x); back = Math.max(back, most - v.x); });
        expect([id, from, gap, back < 30, Math.min(...front.map((u) => d2(u, v))) < 60]).toEqual([id, from, gap, true, true]);
      }
    });

    test("it does not go on alone to where they have been: it comes along when they turn back, and stops when they are sent away", () => {
      for (const id of ["tank", "raider"] as const) for (const dx of [600, 900]) {
        const t = field(), us = [0, 1, 2, 3].map((i) => t.put(id, 0, 0, 25 * i)), v = t.put("mobile_radar", 0, -40); let most = 0;
        attack(t, [...us, v], dx); attack(t, [...us, v], 0, true); expect(t.until(() => { most = Math.max(most, v.x - t.x); return us.every((u) => u.orders.length < 2); }, 400)).toBe(true); const at = v.x - t.x;
        expect(t.until(() => { most = Math.max(most, v.x - t.x); return !v.orders.length; }, 900)).toBe(true); expect([id, dx, at < dx - 60, most < (at + dx) / 2 + 60, v.x < t.x + 100]).toEqual([id, dx, true, true, true]); // it goes to meet them
      }
      const t = field(), us = [0, 1, 2].map((i) => t.put("raider", 0, 0, 25 * i)), v = t.put("mobile_radar", 0, -40); attack(t, [...us, v], 900);
      t.until(() => us.every((u) => !u.orders.length)); t.run(20); expect([v.orders.length, v.x < t.x + 700]).toEqual([1, true]); // on its way to them, as they stand there
      t.order(us, { t: "move", x: t.x, z: t.z + 300 }); t.run(60); const stop = v.x; t.run(60); expect([v.orders.length, v.x - stop, v.x < t.x + 800]).toEqual([0, 0, true]);
      const w = field(), them = [0, 1].map((i) => w.put("raider", 0, 0, 25 * i)), u = w.put("mobile_radar", 0, -40), late = w.put("tank", 0, -480); attack(w, [...them, u, late], 900); // one that is still coming takes it along then
      w.until(() => them.every((r) => !r.orders.length)); expect(d2(u, late)).toBeGreaterThan(300); w.order(them, { t: "move", x: w.x, z: w.z + 300 }); w.run(320); expect([d2(u, late) < 150, u.x > w.x + 640]).toEqual([true, true]);
    });

    test("one that has other things to do first does not hold it back, wherever that one stands in the list", () => {
      for (const last of [false, true]) for (const how of ["builds", "walks"] as const) {
        const t = field(), v = t.put("mobile_radar", 0, 0), other = t.put(how === "builds" ? "commander" : "tank", 0, 40), front = three(t, 70), all = [v, ...(last ? [...front, other] : [other, ...front])];
        if (how === "walks") busy(t, other); else for (let i = 0; i < 5; i++) t.order([other], { t: "build", def: "solar", x: t.x + 40, z: t.z - 60 - 50 * i }, true);
        attack(t, all, SPAN, true); let far = 0; t.run(250, () => { far = Math.max(far, Math.min(...front.map((u) => d2(u, v)))); });
        expect([last, how, other.orders.length > 1, far < 200, v.x > t.x + 500]).toEqual([last, how, true, true, true]);
      }
      const t = field(), v = t.put("mobile_radar", 0, 0), other = t.put("tank", 0, 40), front = three(t, 70); busy(t, other); // on a patrol too, at each of its points
      t.order([v, other, ...front], { t: "patrol", x: t.x + 400, z: t.z }, true); let far = 0; t.run(500, () => { far = Math.max(far, Math.min(...front.map((u) => d2(u, v)))); }); expect(far).toBeLessThan(150);
    });

    test("on the way back of a patrol too, when the one it is behind falls", () => {
      const t = field(), v = t.put("mobile_radar", 0, 0), other = t.put("tank", 0, 200, 50), first = t.put("tank", 0, 40), second = t.put("tank", 0, -150); for (let i = 0; i < MAX_ORDERS - 2; i++) t.order([other], { t: "move", x: t.x + 180 + (i % 2) * 40, z: t.z + 50 }, true);
      t.order([v, other, first, second], { t: "patrol", x: t.x + 400, z: t.z }, true); t.run(180); expect(t.until(() => v.x < t.x + 205, 200)).toBe(true);
      expect([v.px > v.x, second.px > second.x, d2(v, other) < d2(v, second)]).toEqual([true, true, true]); t.s["hurt"](first, 1e9, 1); t.run(100);
      expect([second.x < t.x, second.px > second.x, d2(v, second) < 150, other.orders.length > 2]).toEqual([true, true, true, true]);
    });

    test("with nobody else it goes along with one that has other things to do first, until another is on the way", () => {
      const t = field(), v = t.put("mobile_radar", 0, 0), long = t.put("tank", 0, 0, 40), short = t.put("tank", 0, 0, -200); busy(t, long); t.order([short], { t: "move", x: t.x - 100, z: t.z - 300 }, true);
      attack(t, [v, long, short], SPAN, true); t.run(20); expect(d2(v, long)).toBeLessThan(150); t.until(() => short.orders.length === 1); t.run(150); expect([long.orders.length > 1, d2(v, short) < 200]).toEqual([true, true]);
      const u = field(), w = u.put("mobile_radar", 0, 0), last = u.put("tank", 0, 0, 40), front = three(u, 70); busy(u, last); attack(u, [w, last, ...front], SPAN, true); u.run(60); for (const f of front) u.s["hurt"](f, 1e9, 1);
      u.run(150); expect([w.orders.length, d2(w, last) < 150]).toEqual([1, true]); // those on their way have fallen
    });

    test("when some have arrived and the rest have other things to do first, it goes to its own place", () => {
      const t = field(), v = t.put("mobile_radar", 0, 200), other = t.put("tank", 0, 180), front = three(t, 480); for (let i = 0; i < 40 - 1; i++) t.order([other], { t: "move", x: t.x + 180 + (i % 2) * 40, z: t.z + 20 }, true);
      attack(t, [v, other, ...front], 700, true); t.until(() => !v.orders.length, 400); expect([other.orders.length > 1, v.x > t.x + 640]).toEqual([true, true]);
    });

    test("those who gave up on the way have not got there: it does not go on without them", () => {
      const t = field(), front = [0, 1, 2].map((i) => t.put("tank", 0, 100, 200 + 25 * i)), v = t.put("mobile_radar", 0, 0); // these three are shut in, and it is not
      for (let k = -100; k <= 100; k += CELL / 2) for (const w of [84, 92, 100]) for (const [i, j] of [[k, w], [k, -w], [w, k], [-w, k]] as const) t.s.map.blocked[t.s.nav.cell(t.x + 100 + i, t.z + 225 + j)] = 1;
      t.s.nav.version++; attack(t, [v, ...front], SPAN); t.run(20); expect(front.map((u) => [u.orders.length, u.x < t.x + 200])).toEqual([[0, true], [0, true], [0, true]]);
      t.run(200); expect([v.orders.length, Math.abs(v.x - t.x) < 60]).toEqual([0, true]);
    });

    test("when what they attack has fallen or got away it goes nowhere, also when one of them still has that order in its queue", () => {
      for (const how of ["falls", "gets away"]) {
        const t = field(), foe = t.post(how === "falls" ? "bastion" : "raider", how === "falls" ? 420 : 180), v = t.put("mobile_radar", 0, 0), other = t.put("tank", 0, 0, 60), front = three(t, 60); t.run(5); busy(t, other, 30); if (how === "falls") foe.hp = 300;
        t.order([v, other, ...front], { t: "attack", target: foe.id }, true); if (how !== "falls") t.s.issue(1, { c: "order", units: [foe.id], order: { t: "move", x: t.x + 1050, z: t.z - 380 } });
        expect([t.until(() => front.every((u) => !u.orders.length), 600), foe.dead]).toEqual([true, how === "falls"]); t.run(3); const { x, z } = v; t.run(60);
        expect([how, other.orders.at(-1)?.t, v.orders.length, d2(v, { x, z }) < 10, Math.min(...front.map((u) => d2(u, v))) < 200]).toEqual([how, "attack", 0, true, true]);
      }
    });
  });

  test("turns back to the nearest of the others when all those it was with have fallen", () => {
    const t = field(), tanks = [0, 1].map((i) => t.put("tank", 0, 700, 30 * i)), v = t.put("mobile_radar", 0, 655), late = t.put("tank", 0, 0);
    t.order([...tanks, v, late], { t: "attackMove", x: t.x + 1000, z: t.z }); t.run(20); for (const u of tanks) t.s["hurt"](u, 1e9, 1);
    t.run(3); const { x } = v; t.run(60); expect(v.x).toBeLessThan(x - 40); expect(t.until(() => !v.orders.length, 900)).toBe(true); expect([v.x > t.x + 900, d2(v, late) < 100]).toEqual([true, true]);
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

  describe("when a model has told some of them something before in the same answer", () => {
    /** Four Huskarls in the squad main and a Vor in eyes, or aircraft instead of the Huskarls. */
    const camp = (id: DefId = "tank") => {
      const t = field(), main = [0, 1, 2, 3].map((i) => t.put(id, 0, 0, 30 * i)), v = t.put("mobile_radar", 0, -40), foe = t.post("bastion", 420), c = new LlmCommander(t.s, 0), at = (dx: number) => sectorOf(t.x + dx, t.z, t.s.map.size); t.run(5);
      c.execute({ plan: "", orders: [{ do: "squad", who: "reserve", what: "main", type: id }, { do: "squad", who: "reserve", what: "eyes", type: "mobile_radar" }] });
      const tell = (...orders: LlmOrder[]) => { c.execute({ plan: "", orders }); return { main: main.map((u) => u.orders.map((o) => o.t).join()), vor: v.orders.map((o) => o.t).join(), with: v.orders.flatMap((o) => ("with" in o && o.with ? [o.with.map(([u, q]) => u.orders.indexOf(q))] : [])), failed: c.failed, got: c.outcomes.map((o) => o.got) }; };
      return { ...t, main, v, foe, c, at, tell };
    };
    const four = <T,>(what: T) => [what, what, what, what];

    test("it goes along all the same, with what each of them has to do last", () => {
      let t = camp(); expect(t.tell({ do: "move", who: "main", where: t.at(-60) }, { do: "attack", who: "army", where: t.at(SPAN) })).toEqual({ main: four("move,attackMove"), vor: "attackMove", with: [four(1)], failed: [], got: ["taken", "taken"] });
      t = camp(); expect(t.tell({ do: "attack", who: "main", where: t.at(SPAN) }, { do: "attack", who: "army", where: t.at(SPAN) })).toEqual({ main: four("attackMove,attackMove"), vor: "attackMove", with: [four(1)], failed: [], got: ["taken", "taken"] });
      t = camp(); expect(t.tell({ do: "move", who: "eyes", where: t.at(60) }, { do: "attack", who: "army", where: t.at(SPAN) })).toEqual({ main: four("attackMove"), vor: "move,attackMove", with: [four(0)], failed: [], got: ["taken", "taken"] });
      t = camp(); expect(t.tell({ do: "move", who: "main", where: t.at(-60) }, { do: "patrol", who: "army", where: t.at(300) })).toMatchObject({ vor: "patrol,patrol", with: [four(2), four(2)] });
    });

    test("and stays behind them", () => {
      const t = camp(); t.foe.reload = 0; t.foe.hp = 3600; t.tell({ do: "move", who: "main", where: t.at(-60) }, { do: "attack", who: "army", where: t.at(SPAN) });
      t.run(300, () => { if (!t.foe.dead && d2(t.v, t.foe) < 280) expect(d2(t.v, t.foe)).toBeGreaterThan(Math.min(...t.main.filter((u) => !u.dead).map((u) => d2(u, t.foe)))); });
      expect([t.v.dead, t.v.x > t.x + 20]).toEqual([false, true]);
    });

    test("an attack on something is no failure because of it, and what comes next waits for that", () => {
      let t = camp(), focus: LlmOrder = { do: "focus", who: "army", what: `#${t.foe.id}` }; const back: LlmOrder = { do: "move", who: "army", where: "H8" };
      expect(t.tell({ do: "move", who: "eyes", where: t.at(60) }, focus, back)).toEqual({ main: four("attack,move"), vor: "move,attackMove,move", with: [four(0)], failed: [], got: ["taken", "taken", "taken"] });
      t = camp(); expect(t.tell({ do: "move", who: "main", where: t.at(-60) }, focus, back)).toEqual({ main: four("move,attack,move"), vor: "attackMove,move", with: [four(1)], failed: [], got: ["taken", "taken", "taken"] });
      t = camp("bomber"); expect(t.tell({ do: "move", who: "main", where: t.at(-60) }, focus, back)).toEqual({ main: four("move,attack,move"), vor: "move", with: [], failed: [], got: ["taken", "part", "taken"] }); // aircraft do not take it along
      t = camp(); expect(t.tell({ do: "focus", who: "eyes", what: `#${t.foe.id}` })).toMatchObject({ vor: "", failed: [`focus #${t.foe.id} by eyes: those units cannot attack`], got: ["refused"] });
    });

    test("it knows of all who go, also when one of them is new and in the same command", () => {
      const all = (t: ReturnType<typeof camp>) => (t.v.orders.at(-1) as { with?: [Unit, Order][] }).with!.map(([u]) => u.id).sort();
      for (const first of ["main", "eyes"]) for (const later of [{ do: "attack", where: "" }, { do: "patrol", where: "" }, { do: "focus", what: "" }] as LlmOrder[]) {
        const t = camp(), fresh = t.put("tank", 0, 0, 150); t.run(3); if (later.do === "focus") later.what = `#${t.foe.id}`; else later.where = t.at(SPAN);
        expect([t.tell({ do: "move", who: first, where: t.at(-60) }, { ...later, who: "army" }).failed, all(t)]).toEqual([[], [...t.main, fresh].map((u) => u.id).sort()]);
      }
      const t = camp(), fresh = t.put("tank", 0, 0, 150); t.run(3); t.tell({ do: "move", who: "main", where: t.at(-60) }, { do: "attack", who: "army", where: t.at(SPAN) });
      t.s["hurt"](fresh, 1e9, 1); t.run(150); expect(Math.min(...t.main.map((u) => d2(t.v, u)))).toBeLessThan(150); // it does not stop when the new one falls
    });

    test("whoever could not take an order does the next one at once, and not after what it did before", () => {
      for (const before of [[], [{ do: "move", who: "main", where: "H8" }]] as LlmOrder[][]) {
        const t = camp("bomber"), brokk = t.put("engineer", 0, 0, 150), focus: LlmOrder = { do: "focus", who: `main, eyes, #${brokk.id}`, what: `#${t.foe.id}` }, west: LlmOrder = { do: "move", who: `eyes, #${brokk.id}, main`, where: t.at(-60) }; t.run(3);
        t.tell({ do: "patrol", who: `eyes, #${brokk.id}`, where: t.at(200) }); expect([t.v, brokk].map((u) => u.orders.length)).toEqual([2, 2]);
        const { vor, main } = t.tell(...before, focus, west); expect([vor, brokk.orders.map((o) => o.t), main[0]]).toEqual(["move", ["move"], before.length ? "move,attack,move" : "attack,move"]);
      }
    });

    test("it gets a command of its own only when that is needed, with the names of those who took the order in the others", () => {
      const sent = (t: ReturnType<typeof camp>, ...orders: LlmOrder[]) => {
        const all: unknown[] = [], name = (ids: number[]) => ids.map((id) => (id === t.v.id ? "vor" : t.s.get(id)!.def.id)).join();
        t.s.watch = (h) => { if (h.e === "command" && h.cmd.c === "order") all.push([h.cmd.order.t, name(h.cmd.units), !!h.cmd.queue, ...(h.cmd.with ? [name(h.cmd.with)] : [])]); }; t.tell(...orders); return all;
      };
      let t = camp(); const four = "tank,tank,tank,tank", attack: LlmOrder = { do: "attack", who: "army", where: t.at(SPAN) }, move: LlmOrder = { do: "move", who: "army", where: "H8" }, main: LlmOrder = { ...move, who: "main" };
      expect(sent(t, attack, attack)).toEqual([["attackMove", `${four},vor`, false], ["attackMove", `${four},vor`, true]]);
      expect(sent(camp(), main, move)).toEqual([["move", four, false], ["move", "vor", false], ["move", four, true]]);
      expect(sent(camp(), main, attack)).toEqual([["move", four, false], ["attackMove", four, true], ["attackMove", "vor", false, four]]);
      t = camp(); const full = t.main[0]!; for (let i = 0; i < MAX_ORDERS; i++) t.order([full], { t: "move", x: t.x + 10 * i, z: t.z }, true); // no room for one more
      expect(sent(t, { ...main, who: "eyes" }, { ...attack, queue: true })).toEqual([["move", "vor", false], ["attackMove", four, true], ["attackMove", "vor", true, "tank,tank,tank"]]);
    });

    test("a match played again from its commands goes the same way", () => {
      const t = camp(), log: { tick: number; cmd: string }[] = []; t.s.watch = (h) => { if (h.e === "command") log.push({ tick: t.s.tick, cmd: JSON.stringify(h.cmd) }); };
      t.tell({ do: "move", who: "main", where: t.at(-60) }, { do: "attack", who: "army", where: t.at(SPAN) }); t.run(200);
      expect(log.map((l) => "with" in JSON.parse(l.cmd))).toEqual([false, false, true]); // the move, the attack of the Huskarls, and that of the Vor
      const u = camp(); for (const l of log) { expect(l.tick).toBe(u.s.tick); u.s.issue(0, JSON.parse(l.cmd)); } u.run(200);
      expect([u.v, ...u.main].map((w) => [w.x, w.z])).toEqual([t.v, ...t.main].map((w) => [w.x, w.z]));
    });
  });
});
