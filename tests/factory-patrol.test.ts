import { describe, expect, test } from "bun:test";
import { Routes } from "../src/render/routes.ts";
import { CELL, type DefId } from "../src/sim/defs.ts";
import { MAX_ORDERS, Sim, type Order, type Unit, type Walk } from "../src/sim/sim.ts";

type Spot = { x: number; z: number };
const d2 = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
/** A factory of side 0 near its Jarl, with all it needs, and three places around it that can be walked to. */
function plant(id: DefId = "land_factory") {
  const s = new Sim(7, [{ name: "A" }, { name: "B" }]), b = s.commander(0)!, at = s.findPlacement(id, b.x + 90, b.z)!, f = s.spawn(id, 0, at.x, at.z, 1), free = (x: number, z: number) => s.nav.center(s.nav.nearestFree(x, z));
  const main = s.nav.field(s.nav.nearestFree(b.x, b.z)), places = [[260, 0], [260, 220], [0, 260]].map(([x, z]) => free(f.x + x!, f.z + z!));
  for (const p of places) expect(s.nav.reachable(main, p.x, p.z)).toBe(true);
  const step = (n: number, each = () => {}) => { for (let i = 0; i < n; i++) { Object.assign(s.players[0]!, { metal: 900, energy: 900 }); s.step(); each(); } };
  const patrol = (p: Spot) => s.issue(0, { c: "rally", factory: f.id, ...p, patrol: true });
  /** what it makes next, as soon as it is out */
  const make = (def: DefId): Unit => { const had = new Set(s.units); expect(s.issue(0, { c: "produce", factory: f.id, def, count: 1 })).toBeNull(); for (let i = 0; i < 3000; i++) { step(1); const u = s.units.find((v) => !had.has(v) && v.def.id === def); if (u) return u; } throw new Error(`no ${def}`); };
  /** the places that a unit comes to, in their turn */
  const round = (u: Unit, of: Spot[], n: number) => { const seen: number[] = []; step(n, () => { const i = of.findIndex((p) => d2(u, p) < 60); if (i >= 0 && i !== seen.at(-1)) seen.push(i); }); return seen; };
  return { s, f, places: places as [Spot, Spot, Spot], step, patrol, make, round };
}
const goals = (os: Order[]) => os.map((o) => ("fx" in o ? [o.t, Math.round(o.fx!), Math.round(o.fz!)] : [o.t]));

describe("a factory with a patrol", () => {
  test.each([["land_factory", "scout"], ["land_factory", "engineer"], ["land_factory_2", "mobile_radar"], ["air_factory", "fighter"]] as const)("an %s sends a new %s round its points, again and again", (id, def) => {
    const t = plant(id);
    for (const p of t.places) expect(t.patrol(p)).toBeNull();
    const u = t.make(def);
    expect(goals(u.orders)).toEqual(t.places.map((p) => ["patrol", Math.round(p.x), Math.round(p.z)]));
    expect(t.round(u, t.places, 1500).slice(0, 5)).toEqual([0, 1, 2, 0, 1]);
    expect(u.orders.length).toBe(3);
  });

  test("with one point they go back and forth between that and the factory", () => {
    const t = plant(), [p] = t.places; t.patrol(p);
    const u = t.make("scout"), home = t.s.beat(t.f)[1]!;
    expect(d2(home, t.f)).toBeLessThan(120);
    expect(t.round(u, [p, home], 1200).slice(-4)).toEqual(expect.arrayContaining([0, 1]));
    expect(u.orders.length).toBe(2);
  });

  describe.each([[3, 792, 1224], [3, 1624, 1064], [11, 680, 392]])("beside cliffs, on map %i at %i,%i", (seed, x, z) => {
    const build = () => { const s = new Sim(seed, [{ name: "A" }, { name: "B" }]), f = s.spawn("land_factory", 0, x, z, 1); return { s, f, next: (p: Spot) => { f.orders = []; s.issue(0, { c: "rally", factory: f.id, ...p, patrol: true }); f.making = { def: "scout", progress: 1 }; const had = new Set(s.units); s.step(); return s.units.find((u) => !had.has(u))!; } }; };
    test("every place that a new unit is sent to has a way there", () => {
      const { s, f, next } = build(), cut: string[] = []; let tried = 0;
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2, p = s.nav.center(s.nav.nearestFree(x + Math.sin(a) * 300, z + Math.cos(a) * 300)), u = next(p), field = s.nav.field(s.nav.cell(u.x, u.z)), dry = (q: Spot) => !s.nav.blockedAt(q.x, q.z) && s.nav.reachable(field, q.x, q.z);
        if (dry(p)) { tried++; for (const o of u.orders as Spot[]) if (!dry(o)) cut.push(`${Math.round(p.x)},${Math.round(p.z)}: ${Math.round(o.x)},${Math.round(o.z)}`); }
        u.hp = 0; u.dead = true; s.step(); // or the next one comes out into a crowd
      }
      expect(tried).toBeGreaterThan(20); expect(cut).toEqual([]);
      const r = new Routes(s); r.budget = Infinity; f.orders = []; s.issue(0, { c: "rally", factory: f.id, x: s.map.front.x, z: s.map.front.z, patrol: true }); expect(r.plan(0, [f], [], true).stops[1]!.ok).toBe(true);
    });
  });
  test("and one that came out there does get back", () => {
    const s = new Sim(3, [{ name: "A" }, { name: "B" }]), f = s.spawn("land_factory", 0, 792, 1224, 1), p = { x: 792, z: 920 }; let back = 0, there = false;
    s.issue(0, { c: "rally", factory: f.id, ...p, patrol: true }); f.making = { def: "scout", progress: 1 }; s.step(); const u = s.units.at(-1)!; expect(u.def.id).toBe("scout");
    for (let i = 0; i < 2500; i++) { s.step(); if (d2(u, p) < 60) there = true; else if (there && d2(u, f) < 150) { there = false; back++; } }
    expect(back).toBeGreaterThan(1);
  });

  test("is not sent round the corner of two cliffs, where a straight line is open and no way leads", () => {
    const s = new Sim(2, [{ name: "A" }, { name: "B" }]), f = s.spawn("land_factory", 0, 1752, 344, 1), cut: string[] = []; let apart = 0;
    s.issue(0, { c: "rally", factory: f.id, x: 992.59, z: 48.13, patrol: true });
    for (let i = 0; i < 80; i++) {
      f.making = { def: "scout", progress: 1 }; const had = new Set(s.units); s.step(); const u = s.units.find((v) => !had.has(v))!, field = s.nav.field(s.nav.cell(u.x, u.z));
      for (const o of u.orders as Spot[]) if (!s.nav.reachable(field, o.x, o.z)) cut.push(`${Math.round(o.x)},${Math.round(o.z)}`);
      if (d2(u.orders[0] as Spot, { x: 992.59, z: 48.13 }) > 1) apart++;
      u.hp = 0; u.dead = true; s.step();
    }
    expect(cut).toEqual([]); expect(apart).toBeGreaterThan(20); // they still spread where they can
  });

  test("with open land all round, the factory end is a little away from the factory, for what walks and what flies", () => {
    for (const id of ["land_factory", "air_factory"] as const) { const t = plant(id), edge = (t.f.def.size * CELL) / 2; t.patrol(t.places[0]); expect(d2(t.s.beat(t.f)[1]!, t.f)).toBeCloseTo(edge + 50, 3); }
  });

  test("what flies spreads over water and cliffs too, and its factory end is there as well", () => {
    const t = plant("air_factory"), { nav } = t.s, a = Math.atan2(t.places[0].x - t.f.x, t.places[0].z - t.f.z), edge = (t.f.def.size * CELL) / 2, out = { x: t.f.x + Math.sin(a) * (edge + 50), z: t.f.z + Math.cos(a) * (edge + 50) };
    for (const p of [out, t.places[0]]) for (let i = -48; i <= 48; i += CELL) for (let j = -48; j <= 48; j += CELL) if (d2({ x: p.x + i, z: p.z + j }, t.f) > edge + 20) t.s.map.blocked[nav.cell(p.x + i, p.z + j)] = 1;
    nav.version++; t.patrol(t.places[0]); const u = t.make("fighter"), [there, home] = u.orders as [Walk, Walk];
    expect(d2({ x: home.fx!, z: home.fz! }, out)).toBeLessThan(0.01);
    expect(d2(there, { x: there.fx!, z: there.fz! })).toBeGreaterThan(1); expect(d2(home, { x: home.fx!, z: home.fz! })).toBeGreaterThan(1);
  });

  test("a place to go to ends the patrol, and a patrol ends that, for what is made from then on", () => {
    const t = plant(), [a, b] = t.places, rally = (p: Spot) => t.s.issue(0, { c: "rally", factory: t.f.id, ...p });
    rally(a); t.patrol(b); expect([t.f.rally, t.f.orders.length]).toEqual([null, 1]);
    const first = t.make("scout"); rally(a); expect([t.f.rally, t.f.orders]).toEqual([{ x: a.x, z: a.z }, []]);
    expect(t.make("scout").orders.map((o) => o.t)).toEqual(["move"]);
    expect(first.orders.map((o) => o.t)).toEqual(["patrol", "patrol"]);
  });

  test("keeps it through an upgrade", () => {
    const t = plant(); t.places.forEach(t.patrol);
    t.s.issue(0, { c: "produce", factory: t.f.id, def: "land_factory_2", count: 1 });
    for (let i = 0; i < 4000 && t.f.def.id !== "land_factory_2"; i++) t.step(1);
    expect(t.f.def.id).toBe("land_factory_2"); expect(t.make("scout").orders.length).toBe(3);
  });

  test("takes points on the map only, no more than a unit can have orders, and only from its owner", () => {
    const t = plant(), { world } = t.s.map.size;
    expect(t.s.issue(1, { c: "rally", factory: t.f.id, x: 500, z: 500, patrol: true })).toBe("not your factory");
    t.patrol({ x: -500, z: world + 500 });
    const [o] = t.f.orders as Spot[]; expect([o!.x, world - o!.z]).toEqual([18, 18]);
    while (t.f.orders.length < MAX_ORDERS) expect(t.patrol(t.places[0])).toBeNull();
    expect(t.patrol(t.places[0])).toContain("no room"); expect(t.f.orders.length).toBe(MAX_ORDERS);
  });
});

describe("the way that is shown for it", () => {
  const near = (p: Spot) => ({ x: expect.closeTo(p.x, 0), z: expect.closeTo(p.z, 0) }), view = (t: ReturnType<typeof plant>, next: Order[] = [], all = true) => { const r = new Routes(t.s); r.budget = Infinity; return r.plan(0, [t.f], next, all); };
  test("a numbered stop for each point, and a way that closes the round", () => {
    const t = plant(); t.places.forEach(t.patrol);
    for (const all of [true, false]) {
      const { stops, legs } = view(t, [], all);
      expect(stops).toMatchObject(t.places.map((p, i) => ({ n: i + 1, t: "patrol", next: false, ok: true, ...near(p) })));
      expect(legs.map((l) => [l.t, l.next])).toEqual(Array(4).fill(["patrol", false])); // there, two on, and back to the first
    }
  });
  test("with one point, the way back to the factory too", () => {
    const t = plant(); t.patrol(t.places[0]);
    expect(view(t).stops).toMatchObject([{ n: 1, next: false, ...near(t.places[0]) }, { n: 2, next: false }]); expect(view(t).legs.length).toBe(3);
  });
  test("what the next click would add, as it then is", () => {
    const t = plant(), at = (p: ReturnType<typeof view>) => p.stops.map((q) => [q.n, q.t, Math.round(q.x), Math.round(q.z)]);
    t.s.issue(0, { c: "rally", factory: t.f.id, ...t.places[2] });
    for (const [i, p] of t.places.entries()) {
      const shown = view(t, [{ t: "patrol", ...p }]);
      expect(shown.stops.map((q) => q.next)).toEqual([[true, true], [false, true], [false, false, true]][i]!);
      t.patrol(p); expect(at(view(t))).toEqual(at(shown));
    }
    expect(at(view(t, [{ t: "move", ...t.places[0] }]))).toEqual(at(view(t))); // other orders are not for a factory
  });
  test.each(["engineer", "tank"] as const)("the factory end is where the next one that comes out goes, and says if there is a way, for an %s", (def) => {
    const s = new Sim(9, [{ name: "A" }, { name: "B" }]), f = s.spawn("land_factory", 0, 696, 1640, 1), r = new Routes(s), p = { x: 990, z: 1802 }; r.budget = Infinity;
    s.issue(0, { c: "rally", factory: f.id, ...p, patrol: true }); s.issue(0, { c: "produce", factory: f.id, def, count: 1 });
    const shown = r.plan(0, [f], [], true).stops[1]!; f.queue = []; f.making = { def, progress: 1 }; expect(r.plan(0, [f], [], true).stops[1]!.ok).toBe(shown.ok);
    s.step(); const u = s.units.at(-1)!, home = u.orders[1] as Walk; expect(u.def.id).toBe(def);
    expect(shown.ok).toBe(s.nav.reachable(s.nav.field(s.nav.cell(p.x, p.z)), home.x, home.z)); expect(d2(shown, { x: home.fx!, z: home.fz! })).toBeLessThan(1);
  });
  test("while it is upgraded, the factory end is where it was", () => {
    const t = plant(); t.patrol(t.places[0]); t.f.making = { def: "tank", progress: 0.1 }; const was = view(t).stops[1]; expect(was!.ok).toBe(true);
    const c = t.s.nav.cell(was!.x, was!.z); t.s.nav.setOccupied([c], 9999); const near = t.s.beat(t.f)[1]!;
    t.f.making = { def: "land_factory_2", progress: 0.1 }; t.f.queue = [{ def: "tank", n: 1 }]; expect(t.s.beat(t.f)[1]).toEqual(near); // also when it has to be right at the door
  });
  test("the factory end does not give away a building of the enemy that nobody has found", () => {
    const t = plant(); t.patrol(t.places[0]); const before = view(t).stops[1]!, c = t.s.nav.cell(before.x, before.z), seen = t.s.beat(t.f)[1]!;
    t.s.nav.setOccupied([c], 9999); expect(d2(t.s.beat(t.f)[1]!, seen)).toBeGreaterThan(10); // the match knows, and its units stay nearer to the factory
    expect(view(t).stops[1]).toEqual(before);
  });
  test.each(["land_factory", "air_factory"] as const)("a click beyond the edge shows where it then goes, for an %s", (id) => {
    const t = plant(id), p = { x: -300, z: t.f.z }, shown = view(t, [{ t: "patrol", ...p }]).stops.map((q) => [q.n, Math.round(q.x), Math.round(q.z)]); t.patrol(p);
    expect(shown).toEqual(view(t).stops.map((q) => [q.n, Math.round(q.x), Math.round(q.z)]));
  });
  test("a factory that has no room for another point shows none", () => {
    const t = plant(); for (let i = 0; i < MAX_ORDERS; i++) t.patrol(t.places[i % 3]!);
    expect(view(t, [{ t: "patrol", x: t.f.x, z: t.f.z + 400 }]).stops.filter((q) => q.next)).toEqual([]);
  });
});
