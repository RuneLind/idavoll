import { describe, expect, test } from "bun:test";
import { CELL, DEFS, SIZES, type DefId } from "../src/sim/defs.ts";
import { Sim, gap, type Order, type Unit } from "../src/sim/sim.ts";

const { cols: COLS } = SIZES.normal, R = DEFS.armed_engineer.holds!;
const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
type Spot = Sim["map"]["spots"][number];
/** An Andvari at the middle of an area far from both bases, with money, and nobody else about. The area has at least three metal spots. */
function field(n = 1) {
  const s = new Sim(7, [{ name: "A" }, { name: "B" }]), away = (p: { x: number; z: number }) => Math.min(...s.map.starts.map((q) => d2(p, q)));
  const around = (p: { x: number; z: number }) => s.map.spots.filter((q) => d2(p, q) <= R), at = s.map.spots.filter((p) => away(p) > 700 && around(p).length >= 3)[0]!;
  const us = Array.from({ length: n }, (_, i) => s.spawn("armed_engineer", 0, ...near(s, at.x + 50 + i * 20, at.z + 50), 1)), u = us[0]!, spots = around(at);
  const put = (id: DefId, owner: number, x: number, z: number, progress = 1) => s.spawn(id, owner, ...near(s, x, z), progress);
  const mex = (p: Spot, owner: number, progress = 1, def: DefId = "mex") => { const m = s["raise"]("mex", owner, p.x, p.z, progress); m.def = DEFS[def]; m.hp = m.def.hp * progress; return m; };
  const own = () => s.map.spots.filter((p) => s.units.some((v) => !v.dead && v.owner === 0 && v.def.id === "mex" && v.progress >= 1 && d2(v, p) < 2)).map((p) => p.id).sort();
  const run = (ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { for (const p of s.players) Object.assign(p, { metal: 900, energy: 900 }); s.step(); s.fx.length = 0; each?.(); } };
  const until = (f: () => boolean, max = 4000) => { let i = 0; while (!f() && i++ < max) run(1); return f(); };
  const hold = (p: { x: number; z: number } = at, who = us, queue = false) => s.issue(0, { c: "order", units: who.map((v) => v.id), order: { t: "hold", x: p.x, z: p.z }, queue });
  /** a tower of the enemy that side 0 has seen, and that does not shoot */
  const know = (id: DefId, x: number, z: number) => { const w = s["raise"](id, 1, x, z, 1); w.reload = 1e9; s.players[0]!.ghosts.set(w.id, { id: w.id, def: w.def, owner: 1, x: w.x, z: w.z }); return w; };
  return { s, u, us, at, spots, put, mex, own, run, until, hold, know, names: spots.map((p) => p.id).sort() };
}
const near = (s: Sim, x: number, z: number): [number, number] => { const c = s.nav.center(s.nav.nearestFree(x, z)); return [c.x, c.z]; };
const busy = (u: Unit) => (u.orders[0] as Extract<Order, { t: "hold" }>).at;

describe("an Andvari that holds an area", () => {
  test("builds an extractor on every metal spot in it and none outside, and then waits in the middle", () => {
    const t = field();
    expect(t.hold()).toBeNull();
    expect(t.until(() => t.own().length === t.names.length)).toBe(true);
    t.run(600);
    expect([t.own(), t.u.orders.length, busy(t.u)]).toEqual([t.names, 1, undefined]);
    expect(d2(t.u, t.at)).toBeLessThan(60);
  });

  test("puts a new one where one was destroyed, again and again", () => {
    const t = field(); for (const p of t.spots) t.mex(p, 0);
    t.hold(); t.run(100);
    for (const p of [t.spots[1]!, t.spots[2]!, t.spots[1]!]) {
      const m = t.s.units.find((v) => v.def.id === "mex" && d2(v, p) < 2)!;
      t.s["hurt"](m, 1e9, 1); t.run(1); expect(t.own()).not.toContain(p.id);
      expect([p.id, t.until(() => t.own().length === t.names.length)]).toEqual([p.id, true]);
    }
  });

  test("repairs one that is damaged, finishes one that was left, and helps one with its upgrade", () => {
    for (const what of ["hurt", "begun", "growing", "deep"] as const) {
      const t = field(), all = t.spots.map((p, i) => t.mex(p, 0, what === "begun" && i === 1 ? 0.3 : 1, what === "deep" ? "mex_2" : "mex")), m = all.find((v) => d2(v, t.at) > 120)!;
      if (what === "hurt" || what === "deep") m.hp = 100;
      if (what === "growing") t.s.issue(0, { c: "produce", factory: m.id, def: "mex_2", count: 1 });
      t.hold(); let helped = false;
      const fine = () => all.every((v) => v.progress >= 1 && v.hp >= v.def.hp - 1) && (what !== "growing" || m.def.id === "mex_2");
      for (let i = 0; i < 1500 && !fine(); i++) { t.run(1); helped ||= !!t.u.job; }
      expect([what, fine(), helped]).toEqual([what, true, true]);
    }
  });

  test("shoots down an enemy extractor of either level and takes the spot, before what stands in front of it", () => {
    for (const def of ["mex", "mex_2"] as const) {
      const t = field(), p = t.spots.find((q) => d2(q, t.at) > 120)!, m = t.mex(p, 1, 1, def); for (const q of t.spots) if (q !== p) t.mex(q, 0);
      const k = 60 / d2(p, t.at), q = t.s.findPlacement("solar", p.x + (t.at.x - p.x) * k, p.z + (t.at.z - p.z) * k)!, solar = t.s["raise"]("solar", 1, q.x, q.z, 1); expect(d2(q, t.at)).toBeLessThan(d2(p, t.at));
      t.hold();
      expect([def, t.until(() => m.dead), solar.hp > solar.def.hp / 2, t.until(() => t.own().includes(p.id))]).toEqual([def, true, true, true]);
      expect(t.s.players[0]!.stats.killed).toBeGreaterThan(0);
    }
  });

  test("goes to a spot that looks free, finds what is there, and tells nobody before that", () => {
    const t = field(), p = [...t.spots].sort((a, b) => d2(b, t.at) - d2(a, t.at))[0]!, m = t.mex(p, 1); for (const q of t.spots) if (q !== p) t.mex(q, 0);
    expect(d2(p, t.u)).toBeGreaterThan(DEFS.armed_engineer.vision); expect(t.s.players[0]!.ghosts.size).toBe(0);
    expect(t.hold()).toBeNull(); t.run(5);
    expect(busy(t.u)).toBe(p.id);
    expect([t.until(() => m.dead), t.until(() => t.own().includes(p.id))]).toEqual([true, true]);
  });

  test("leaves alone what a tower it knows of can hit, but not what only an anti-air tower covers", () => {
    for (const [tower, goes] of [["laser_tower", false], ["bastion", false], ["aa_tower", true]] as const) for (const there of ["enemy", "own", "free"] as const) {
      const t = field(), p = t.spots.find((q) => d2(q, t.at) > 120)!; for (const q of t.spots) if (q !== p) t.mex(q, 0);
      const m = there === "free" ? null : t.mex(p, there === "own" ? 0 : 1), at = t.s.findPlacement(tower, p.x, p.z)!, w = t.s["raise"](tower, 1, at.x, at.z, 1);
      if (m) m.hp = 200;
      w.reload = 1e9; t.s.players[0]!.ghosts.set(w.id, { id: w.id, def: w.def, owner: 1, x: w.x, z: w.z }); t.hold();
      let went = false; t.run(400, () => { went ||= busy(t.u) === p.id; });
      expect([tower, there, went]).toEqual([tower, there, goes]);
    }
  });

  test("leaves the area when towers cover all of it, and comes back when it knows that they are gone", () => {
    const t = field(), range = DEFS.bastion.weapon!.range; for (const p of t.spots) t.mex(p, 0); t.hold(); t.run(60);
    const inMap = (v: number) => Math.min(SIZES.normal.world - 60, Math.max(60, v)), ring = Array.from({ length: 8 }, (_, i) => ({ x: inMap(t.at.x + Math.sin(i * Math.PI / 4) * 320), z: inMap(t.at.z + Math.cos(i * Math.PI / 4) * 320) }));
    const towers = [{ x: t.at.x + 40, z: t.at.z }, ...ring].map((p) => t.know("bastion", p.x, p.z)); towers[0]!.reload = 0;
    t.run(400); expect([t.u.dead, towers.every((v) => d2(v, t.u) > range), d2(t.u, t.at) > R]).toEqual([false, true, true]);
    for (const v of towers) t.s["hurt"](v, 1e9, 0); const { x, z } = t.u; t.run(100); expect(d2(t.u, { x, z })).toBeLessThan(5); // nobody has seen that
    t.s.players[0]!.ghosts.clear(); expect(t.until(() => d2(t.u, t.at) < 60)).toBe(true);
  });

  test("goes the shortest way out of a tower's reach, wherever it was on its way to before", () => {
    const t = field(); for (const p of t.spots) t.mex(p, 0);
    const w = t.know("laser_tower", t.at.x, t.at.z + 40), a = Math.atan2(t.at.x - w.x, t.at.z - w.z), side = (r: number) => near(t.s, w.x + Math.sin(a + Math.PI / 2) * r, w.z + Math.cos(a + Math.PI / 2) * r), [x, z] = side(110), [fx, fz] = side(-260);
    Object.assign(t.u, { x, z }); t.s.issue(0, { c: "order", units: [t.u.id], order: { t: "move", x: fx, z: fz } }); t.run(1); t.hold();
    let nearest = Infinity; t.run(300, () => { nearest = Math.min(nearest, d2(t.u, w)); });
    expect([nearest > 100, d2(t.u, w) > DEFS.laser_tower.weapon!.range, d2(t.u, { x, z }) < 130]).toEqual([true, true, true]);
  });

  test("waits in the area, near where it worked last, and moves on when a tower covers that place", () => {
    const t = field(), range = DEFS.laser_tower.weapon!.range, all = t.spots.map((p) => t.mex(p, 0)), w = t.know("laser_tower", t.at.x + 30, t.at.z);
    const out = t.s.map.starts.map((p) => near(t.s, p.x, p.z))[0]!; Object.assign(t.u, { x: out[0], z: out[1] }); t.hold();
    expect(t.until(() => d2(t.u, t.at) <= R + CELL)).toBe(true); t.run(100); expect([d2(t.u, t.at) > range, d2(t.u, t.at) <= R + CELL]).toEqual([true, true]);
    const far = [...all].sort((a, b) => d2(b, t.u) - d2(a, t.u)).find((v) => d2(v, w) > range + 40)!; far.hp = far.def.hp - 200;
    expect(t.until(() => far.hp >= far.def.hp - 1)).toBe(true); t.run(200); expect(d2(t.u, far)).toBeLessThan(130);
    const { x, z } = t.u, at = t.s.findPlacement("laser_tower", x + 60, z)!, w2 = t.know("laser_tower", at.x, at.z); t.run(330);
    expect([gap(w, t.u) > range, gap(w2, t.u) > range, d2(t.u, t.at) <= R + CELL]).toEqual([true, true, true]);
  });

  test("stands wholly out of reach, from whichever side it comes, also when the tower only just does not reach the middle", () => {
    const range = DEFS.laser_tower.weapon!.range;
    for (const off of [60, range + 8, range + 25]) for (let i = 0; i < 8; i++) {
      const t = field(), a = i * Math.PI / 4; for (const p of t.spots) t.mex(p, 0);
      const w = t.know("laser_tower", t.at.x, t.at.z + off), [x, z] = near(t.s, w.x + Math.sin(a) * 120, w.z + Math.cos(a) * 120); Object.assign(t.u, { x, z }); t.hold(); t.run(300);
      expect([off, i, gap(w, t.u) > range]).toEqual([off, i, true]);
    }
  });

  test("looks around twice a second while it waits, also when it does not wait in the middle", () => {
    for (const tower of [false, true]) {
      const t = field(); for (const p of t.spots) t.mex(p, 0); if (tower) t.know("laser_tower", t.at.x + 30, t.at.z);
      t.hold(); t.run(300); let looks = 0; const wants = t.s["wants"]; t.s["wants"] = function (...a) { looks++; return wants.apply(this, a); };
      let ways = 0; const { nav } = t.s, field_ = nav.field; nav.field = function (...a) { ways++; return field_.apply(this, a); }; t.run(100);
      expect([tower, looks, ways]).toEqual([tower, 20 * t.spots.length, 0]); // and it does not look for a place to wait again
    }
  });

  test("an extractor that a tower can hit from its edge counts as within reach, and one a little farther out does not", () => {
    for (const [more, goes] of [[2, false], [9, false], [14, true]] as const) {
      const t = field(), p = t.spots.find((q) => d2(q, t.at) > 120)!, m = t.spots.map((q) => t.mex(q, 0)).find((v) => d2(v, p) < 2)!, a = Math.atan2(p.x - t.at.x, p.z - t.at.z), far = DEFS.laser_tower.weapon!.range + more;
      m.hp = 100; t.know("laser_tower", p.x + Math.sin(a) * far, p.z + Math.cos(a) * far); t.hold();
      let went = false; t.run(400, () => { went ||= busy(t.u) === p.id; });
      expect([more, went, m.hp > 100]).toEqual([more, goes, goes]);
    }
  });

  test("does not wait where a tower it knows of can hit it, but goes on with the work out of reach of it", () => {
    for (const from of ["outside", "middle"] as const) {
      const t = field(), range = DEFS.laser_tower.weapon!.range, all = t.spots.map((p) => t.mex(p, 0)), w = t.know("laser_tower", t.at.x + 30, t.at.z), far = [...all].sort((a, b) => d2(b, w) - d2(a, w))[0]!;
      expect(d2(far, w)).toBeGreaterThan(range + 100);
      if (from === "outside") { const [x, z] = near(t.s, far.x + 40, far.z); Object.assign(t.u, { x, z }); }
      const { x, z } = t.u; let nearest = Infinity; t.hold(); t.run(900, () => { nearest = Math.min(nearest, d2(t.u, w)); });
      if (from === "outside") expect([nearest > range, d2(t.u, { x, z }) < 20]).toEqual([true, true]); // it is in the area and out of reach, so it stays there
      expect([from, d2(t.u, w) > range, t.u.hasGoal && !t.u.arrived]).toEqual([from, true, false]);
      far.hp = 100; expect(t.until(() => far.hp >= far.def.hp - 1)).toBe(true);
    }
  });

  test("shoots back at who comes while it shoots an extractor", () => {
    const t = field(), p = t.spots.find((q) => d2(q, t.at) > 120)!; for (const q of t.spots) if (q !== p) t.mex(q, 0);
    const m = t.mex(p, 1, 1, "mex_2"); t.hold(); expect(t.until(() => m.hp < m.def.hp)).toBe(true);
    const foe = t.put("raider", 1, t.u.x + 60, t.u.z); t.run(20);
    expect([foe.hp < foe.def.hp, m.dead]).toEqual([true, false]);
    expect([t.until(() => foe.dead, 300), t.until(() => m.dead), t.until(() => t.own().includes(p.id))]).toEqual([true, true, true]);
  });

  test("builds at once where it has shot one down close by", () => {
    for (let k = 0; k < 4; k++) { // the side learns only every fourth tick that a building is gone
      const t = field(), p = t.at, [x, z] = near(t.s, p.x + 40, p.z); for (const q of t.spots) if (q !== p) t.mex(q, 0);
      Object.assign(t.u, { x, z }); const m = t.mex(p, 1); t.hold();
      expect(t.until(() => m.hp < m.def.hp && t.s.tick % 4 === k)).toBe(true); expect(d2(t.u, p)).toBeLessThan(96); t.s["hurt"](m, 1e9, 0);
      t.run(10); expect([k, t.s.units.some((v) => !v.dead && v.owner === 0 && v.def.id === "mex" && d2(v, p) < 2)]).toEqual([k, true]);
    }
  });

  test("walks on when somebody else destroys the extractor it is on its way to", () => {
    for (let k = 0; k < 4; k++) {
      const t = field(), p = [...t.spots].sort((a, b) => d2(b, t.at) - d2(a, t.at))[0]!, m = t.mex(p, 1); for (const q of t.spots) if (q !== p) t.mex(q, 0);
      t.put("scout", 0, p.x + 60, p.z).def = { ...DEFS.scout, weapon: undefined }; t.run(4); t.hold();
      expect(t.until(() => t.u.speed > 30 && t.s.tick % 4 === k)).toBe(true); expect(d2(t.u, p)).toBeGreaterThan(120);
      t.s["hurt"](m, 1e9, 0); let slowest = Infinity; t.run(6, () => { slowest = Math.min(slowest, t.u.speed); });
      expect([k, slowest > 30, t.until(() => t.own().includes(p.id))]).toEqual([k, true, true]);
    }
  });

  test("goes to look when the extractor it knows of was destroyed out of sight, and builds there", () => {
    const t = field(), p = [...t.spots].sort((a, b) => d2(b, t.at) - d2(a, t.at))[0]!, m = t.know("mex", p.x, p.z); for (const q of t.spots) if (q !== p) t.mex(q, 0);
    expect(d2(p, t.u)).toBeGreaterThan(DEFS.armed_engineer.vision); t.s["hurt"](m, 1e9, 1); t.hold();
    expect(t.until(() => t.own().includes(p.id), 1000)).toBe(true);
  });

  test("shoots at what it passes until the extractor it is on its way to comes into sight", () => {
    const t = field(), p = [...t.spots].sort((a, b) => d2(b, t.at) - d2(a, t.at))[0]!, m = t.know("mex", p.x, p.z); for (const q of t.spots) if (q !== p) t.mex(q, 0);
    const q = t.s.findPlacement("solar", t.u.x + 50, t.u.z)!, solar = t.s["raise"]("solar", 1, q.x, q.z, 1); t.hold();
    expect(t.until(() => t.u.target === solar.id, 20)).toBe(true); let other = 0;
    t.until(() => { if (t.u.target !== solar.id && gap(t.u, solar) < 115) other++; return gap(t.u, solar) > 115 || t.s.detects(0, m) || solar.dead; }); expect(other).toBe(0);
  });

  test("shoots on at the extractor beside what cannot hit it, but first at a tower that is being built", () => {
    for (const [id, progress, first] of [["aa_tower", 1, false], ["flak", 1, false], ["laser_tower", 0.3, true]] as const) {
      const t = field(), p = t.spots.find((q) => d2(q, t.at) > 120)!, m = t.mex(p, 1, 1, "mex_2"); for (const q of t.spots) if (q !== p) t.mex(q, 0);
      t.hold(); expect(t.until(() => m.hp < m.def.hp)).toBe(true); const a = Math.atan2(t.u.x - p.x, t.u.z - p.z), far = DEFS.laser_tower.weapon!.range + 30; // out there it does not cover the spot
      const at = t.s.findPlacement("aa_tower", p.x + Math.sin(a) * far, p.z + Math.cos(a) * far)!, v = t.s.spawn(id, 1, at.x, at.z, progress); expect([d2(v, p) > far - 15, gap(t.u, v) < 115]).toEqual([true, true]);
      t.run(20); expect([id, t.u.target === v.id, v.hp < v.def.hp * progress - 1]).toEqual([id, first, first]);
    }
  });

  test("puts nothing on a spot that somebody was quicker to take, and says when it begins on one", () => {
    const t = field(), p = t.at, [x, z] = near(t.s, p.x + 40, p.z), begun: string[] = []; for (const q of t.spots) if (q !== p) t.mex(q, 0);
    t.s.watch = (e) => { if (e.e === "started") begun.push(e.u.def.id); };
    Object.assign(t.u, { x, z }); t.s.players[0]!.ghosts.clear(); const m = t.mex(p, 1); t.hold(); t.run(1); // it does not know of that one yet
    expect([t.s.units.filter((v) => d2(v, p) < 2).length, begun]).toEqual([1, []]);
    expect(t.until(() => m.dead && t.own().includes(p.id))).toBe(true); expect(begun).toEqual(["mex"]);
  });

  test("repairs what stands near while it waits", () => {
    const t = field(); for (const p of t.spots) t.mex(p, 0);
    t.hold(); t.run(60); const q = t.s.findPlacement("solar", t.u.x + 40, t.u.z)!, solar = t.s["raise"]("solar", 0, q.x, q.z, 1); solar.hp = 100;
    expect(t.until(() => solar.hp >= solar.def.hp - 1, 600)).toBe(true); expect(t.u.orders[0]!.t).toBe("hold");
  });

  test("looks around in each area it comes to, also when they lie so close that it goes round them in a second", () => {
    for (let k = 0; k < 5; k++) { // only one of the five reaches as far as the extractor that needs repair, and each comes up at its own tick
      const t = field(), all = t.spots.map((p) => t.mex(p, 0)), m = [...all].sort((a, b) => d2(b, t.at) - d2(a, t.at))[0]!, a = Math.atan2(t.at.x - m.x, t.at.z - m.z), out = (r: number) => ({ x: m.x + Math.sin(a) * r, z: m.z + Math.cos(a) * r });
      const [x, z] = near(t.s, out(R).x, out(R).z); Object.assign(t.u, { x, z }); m.hp = 100;
      for (let i = 0; i < 5; i++) expect(t.hold(out(i === k ? R - 1 : R + 2), t.us, i > 0)).toBeNull();
      expect([k, t.until(() => busy(t.u) !== undefined, 100)]).toEqual([k, true]);
    }
  });

  test("two of them share the work, and both help with what is left", () => {
    const t = field(2); t.hold(); t.run(20);
    expect(busy(t.us[0]!)).toBeDefined(); expect(busy(t.us[1]!)).toBeDefined(); expect(busy(t.us[0]!)).not.toBe(busy(t.us[1]!));
    const one = field(), p = one.spots[0]!, u2 = one.s.spawn("armed_engineer", 0, one.u.x + 20, one.u.z, 1); for (const q of one.spots) if (q !== p) one.mex(q, 0);
    one.hold(one.at, [one.u, u2]); one.run(20);
    expect([busy(one.u), busy(u2)]).toEqual([p.id, p.id]);
  });

  test("goes round several areas, and what else is queued has its turn too", () => {
    const t = field(), far = t.s.map.spots.filter((p) => d2(p, t.at) > R * 2 && Math.min(...t.s.map.starts.map((q) => d2(p, q))) > 500)[0]!, there = t.s.map.spots.filter((p) => d2(p, far) <= R).map((p) => p.id);
    t.hold(); t.hold(far, t.us, true);
    const all = [...new Set([...t.names, ...there])].sort();
    expect(t.until(() => all.every((id) => t.own().includes(id)), 9000)).toBe(true);
    expect(t.u.orders.map((o) => o.t)).toEqual(["hold", "hold"]);
    const m = t.s.units.find((v) => v.def.id === "mex" && d2(v, t.spots[0]!) < 2)!; t.s["hurt"](m, 1e9, 1); t.run(1);
    expect(t.until(() => t.own().includes(t.spots[0]!.id), 9000)).toBe(true);
    // a walk that waits its turn is done once, and the area is held again after it
    t.hold(); t.s.issue(0, { c: "order", units: [t.u.id], order: { t: "move", x: t.at.x + 100, z: t.at.z }, queue: true });
    expect(t.until(() => t.u.orders.length === 1)).toBe(true); expect(t.u.orders[0]!.t).toBe("hold");
  });

  test("gives up a spot it cannot get to for a while, and does those farther away", () => {
    const t = field(), p = [...t.spots].sort((a, b) => d2(a, t.at) - d2(b, t.at))[1]!, c = Math.floor(p.x / CELL), r = Math.floor(p.z / CELL);
    for (let y = -9; y <= 9; y++) for (let x = -9; x <= 9; x++) if (Math.max(Math.abs(x), Math.abs(y)) > 7) t.s.map.blocked[(r + y) * COLS + c + x] = 1;
    t.s.nav.setOccupied([], 0); t.hold();
    expect(t.until(() => t.own().length === t.names.length - 1)).toBe(true); t.run(900);
    expect(t.own()).toEqual(t.names.filter((id) => id !== p.id));
  });

  test("shoots at what comes near while it works, and lets go of the area when it is told something else", () => {
    const t = field(), foe = t.put("scout", 1, t.u.x + 60, t.u.z); t.hold();
    expect(t.until(() => foe.dead, 300)).toBe(true); expect(t.u.orders[0]!.t).toBe("hold");
    t.s.issue(0, { c: "stop", units: [t.u.id] }); const n = t.own().length; t.run(600);
    expect([t.u.orders.length, t.own().length - n < 2]).toEqual([0, true]);
  });

  test("the order is refused where there is no metal, and by whoever cannot do it", () => {
    const t = field(), bare = Array.from({ length: 4000 }, (_, i) => ({ x: 30 + (i % 63) * 32, z: 30 + Math.floor(i / 63) * 32 })).find((p) => t.s.map.spots.every((q) => d2(p, q) > R)), tank = t.put("tank", 0, t.u.x + 80, t.u.z), small = t.put("engineer", 0, t.u.x, t.u.z + 60);
    if (bare) expect(t.hold(bare)).toBe("there is no metal spot in that area");
    expect(t.hold(t.at, [tank, small])).toBe("those units cannot hold an area");
    const took: number[] = []; expect(t.s.issue(0, { c: "order", units: [tank.id, t.u.id, small.id], order: { t: "hold", ...t.at } }, undefined, took)).toBeNull();
    expect([took, tank.orders.length, small.orders.length]).toEqual([[t.u.id], 0, 0]);
    expect(Object.values(DEFS).filter((d) => d.holds).map((d) => d.id)).toEqual(["armed_engineer"]);
  });

  test("the same orders give the same match", () => {
    const play = () => { const t = field(2); t.mex(t.spots[1]!, 1); t.hold(); t.run(1200); return t.s.hash(); };
    expect(play()).toBe(play());
  });
});

describe("telling it to", () => {
  test("a recording keeps the order, and says what it was", async () => {
    const { DrawingWriter, readDrawing } = await import("../src/record/drawing.ts"), { Trail } = await import("../src/record/bytes.ts"), { sound } = await import("../src/record/log.ts");
    const t = field(), to = new Trail(), w = new DrawingWriter(t.s, to); t.hold(); t.s.issue(0, { c: "order", units: [t.u.id], order: { t: "move", x: 1000, z: 1000 }, queue: true }); w.sample(); // with an order after it, so that one sees where it ends
    const got = [...readDrawing(to.from())].flatMap((d) => (d.k === "sample" ? d.units : [])).find((u) => u.id === t.u.id)!;
    expect(got.orders).toEqual([{ t: "hold", x: t.at.x, z: t.at.z }, { t: "move", x: 1000, z: 1000, fx: 1000, fz: 1000 }]);
    expect(sound({ tick: 1, e: "command", side: 0, cmd: { c: "order", units: [t.u.id], order: { t: "hold", x: 1, z: 2 } } })).toBe(true);
  });

  test("a model does it with one order, hears why when it cannot be, and the brief has the right size", async () => {
    const { LlmCommander } = await import("../src/llm/commander.ts"), { buildBrief } = await import("../src/llm/brief.ts");
    const t = field(), c = new LlmCommander(t.s, 0), tell = (who: string, where: string) => { c.execute({ plan: "", orders: [{ do: "hold", who, where }] }); return [...c.failed]; };
    expect(tell("armed_engineer", t.at.id)).toEqual([]);
    expect(t.u.orders).toMatchObject([{ t: "hold", x: t.at.x, z: t.at.z }]);
    expect(c.report()).toMatch(new RegExp(`ENGINEERS #${t.u.id} armed_engineer [A-P]\\d+ hold [A-P]\\d+`));
    t.put("engineer", 0, t.u.x + 40, t.u.z); expect(tell("engineer", t.at.id).join()).toContain("nobody matches");
    expect(buildBrief(t.s, 0, "")).toContain(`within ${R} units`);
  });
});
