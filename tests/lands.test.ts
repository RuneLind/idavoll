import { describe, expect, test } from "bun:test";
import { check } from "../scripts/check-recording.ts";
import { SkirmishAI } from "../src/ai/skirmish.ts";
import { buildBrief } from "../src/llm/brief.ts";
import { sectorOf } from "../src/llm/places.ts";
import { playAgain, stateOf } from "../src/record/again.ts";
import { glance } from "../src/record/glance.ts";
import { landOf, mapCalled, mapTag, readLog, untag, type Line } from "../src/record/log.ts";
import { CELL, LANDS, OPEN, isLand, type LandName, type OutsetName, type SizeName } from "../src/sim/defs.ts";
import { mapOf } from "../src/sim/lands.ts";
import { flood, generateMap, roomAt, type GameMap } from "../src/sim/map.ts";
import { INF } from "../src/sim/nav.ts";
import { Sim, type Unit } from "../src/sim/sim.ts";
import { doors, type Ways } from "../src/sim/waves.ts";

type At = { x: number; z: number };
const MADE = (Object.keys(LANDS) as LandName[]).filter((l) => l !== OPEN), SIZE = ["normal", "large"] as const, WAYS = [1, 2, 3] as const;
const every = MADE.flatMap((land) => SIZE.map((size) => [land, size] as const));
const hold = (land?: LandName, ways: Ways = 1, seed = 7, outset: OutsetName = "economy", size?: SizeName) => new Sim(seed, [{ name: "You" }, { name: "The waves" }], size, outset, ways, land);
const d2 = (a: At, b: At) => Math.hypot(a.x - b.x, a.z - b.z), cell = (m: GameMap, p: At) => Math.floor(p.z / CELL) * m.size.cols + Math.floor(p.x / CELL);
/** Where one gets to from home when nobody can pass through these ways in. Each is shut straight across, from cliff to cliff and no deeper, so that a gap right beside it still counts as one. */
function around(m: GameMap, shut: At[]): Uint8Array {
  const n = m.size.cols, no = m.blocked.slice(), home = m.starts[0]!;
  for (const p of shut) {
    const r = d2(p, home), c = (p.x - home.x) / r, s = (p.z - home.z) / r;
    for (let i = 0; i < no.length; i++) { const x = ((i % n) + 0.5) * CELL - home.x, z = (Math.floor(i / n) + 0.5) * CELL - home.z; if (Math.abs(x * c + z * s - r) < 24 && Math.abs(z * c - x * s) < 130) no[i] = 1; }
  }
  return flood(n, no, home);
}

/** For each direction: the ways in that the roads home go through, from where those in a big wave begin. -1: they begin behind the line, -2: none begin at the door. */
function roads(land: LandName, ways: Ways, seed: number, size: SizeName, n = 21): number[][] {
  const s = hold(land, ways, seed, "bare", size), { map, nav } = s, w = s.waves!, home = map.starts[0]!, inside = around(map, map.passes), f = nav.field(nav.nearestFree(home.x, home.z)), used = map.doors.map(() => new Set([-2]));
  w.n = n; s.tick = w.next; w.step();
  const sent = s.units.filter((u) => u.owner === 1), share = used.flatMap((_, k) => Array<number>(Math.ceil((sent.length - k) / ways)).fill(k)); // one direction after the other
  sent.forEach((u, i) => {
    let c = nav.cell(u.x, u.z), way = -1; if (c === cell(map, map.doors[share[i]!]!)) used[share[i]!]!.delete(-2);
    if (inside[c]) { used[share[i]!]!.add(-1); return; }
    for (let next = nav.down(f, c); next !== c; next = nav.down(f, c)) { c = next; const at = nav.center(c), p = map.passes.findIndex((q) => d2(q, at) < 125); if (p >= 0) way = p; }
    used[share[i]!]!.add(way);
  });
  return used.map((u) => [...u].sort());
}

describe.each(every)("%s on a %s map", (land, size) => {
  // On the last ones the first map tried has a gap right beside the way in, or too little metal behind the line.
  const hard: [Ways, number][] = land !== "midgard" ? [] : size === "large" ? [[1, 71], [2, 6]] : [[3, 3], [2, 81]];
  const all = [...WAYS.flatMap((ways) => [7, 42, 118 + ways].map((seed): [Ways, number] => [ways, seed])), ...hard].map(([ways, seed]) => ({ ways, seed, m: mapOf(seed, size, land, ways) }));

  test("has as many ways in as there are directions, and no other", () => {
    for (const { ways, seed, m } of all) {
      const at = (shut: At[]) => { const to = around(m, shut); return m.doors.map((d) => to[cell(m, d)]); };
      expect([ways, seed, m.passes.length, m.doors.length, at([])]).toEqual([ways, seed, ways, ways, m.doors.map(() => 1)]);
      expect([ways, seed, at(m.passes)]).toEqual([ways, seed, m.doors.map(() => 0)]);
      m.passes.forEach((p, i) => expect([ways, seed, i, at(m.passes.filter((o) => o !== p))[i]]).toEqual([ways, seed, i, 1]));
    }
  });

  test("has metal behind the line and outside it, all of it within reach", () => {
    for (const { ways, seed, m } of all) {
      const inside = around(m, m.passes), reach = flood(m.size.cols, m.blocked, m.starts[0]!), ids = m.spots.map((s) => s.id);
      expect([ways, seed, m.spots.filter((s) => inside[cell(m, s)]).length, m.spots.every((s) => roomAt(m.size.cols, reach, s)), new Set(ids).size]).toEqual([ways, seed, 9, true, ids.length]);
      expect(m.spots.length).toBeGreaterThan(size === "large" ? 30 : 18);
      for (const s of m.spots) expect([ways, seed, s.id, s.x % CELL, s.z % CELL, m.spots.some((o) => o !== s && d2(o, s) < 90)]).toEqual([ways, seed, s.id, 0, 0, false]);
    }
  });

  test("lets waves begin far from the base, on free ground inside the map", () => {
    for (const { ways, seed, m } of all) m.doors.forEach((d, i) => expect([ways, seed, m.blocked[cell(m, d)], d2(d, m.starts[0]!) > d2(m.passes[i]!, m.starts[0]!) + 100, Math.min(d.x, d.z, m.size.world - d.x, m.size.world - d.z) >= 150]).toEqual([ways, seed, 0, true, true]));
  });

  if (land === "utgard") test("has a gap in the outer ridge straight before each way in, when there are several", () => {
    for (const { ways, seed, m } of all) if (ways > 1) m.passes.forEach((p, k) => {
      const home = m.starts[0]!, r = d2(p, home), far = (1080 * m.size.world) / 2048, shut: number[] = [];
      for (let d = far - 50; d <= far + 50; d += CELL) if (m.blocked[cell(m, { x: home.x + ((p.x - home.x) / r) * d, z: home.z + ((p.z - home.z) / r) * d })]) shut.push(d);
      expect([ways, seed, k, shut]).toEqual([ways, seed, k, []]);
    });
  });

  test("gives every direction a way in of its own, for all in a big wave", () => {
    for (const [ways, seed] of (size === "large" ? [[2, 2], [3, 2], [3, 5]] : [[1, 33], [2, 3], [2, 5], [2, 11], [3, 12]]) as [Ways, number][]) expect([ways, seed, roads(land, ways, seed, size)]).toEqual([ways, seed, [0, 1, 2].slice(0, ways).map((k) => [k])]);
  });

  test("is the same each time, and another one for another number", () => {
    const [a, b, c] = [7, 7, 8].map((s) => mapOf(s, size, land, 2)); expect(a).toEqual(b!); expect(Bun.hash(a!.heights)).not.toBe(Bun.hash(c!.heights));
  });

  test("gives every start its buildings, all inside and none on the commander", () => {
    for (const [outset, mex, solar] of [["bare", 0, 0], ["economy", 3, 4], ["big", 6, 12]] as const) for (const ways of WAYS) {
      const seed = [3, 7, 42][ways - 1]!, s = hold(land, ways, seed, outset, size), inside = around(s.map, s.map.passes), mine = s.units.filter((u) => u.owner === 0 && u.def.cls === "building"), jarl = s.commander(0)!, n = (id: string) => mine.filter((u) => u.def.id === id).length;
      expect([outset, ways, seed, n("mex"), n("solar"), n("land_factory_2"), mine.every((u) => inside[cell(s.map, u)])]).toEqual([outset, ways, seed, mex, solar, outset === "big" ? 1 : 0, true]);
      for (const u of mine) expect(Math.max(Math.abs(u.x - jarl.x), Math.abs(u.z - jarl.z)) - (u.def.size * CELL) / 2).toBeGreaterThanOrEqual(40);
    }
  });
});

test("an ordinary map is made as ever, whatever the number of directions, and a match with two bases gets no other", () => {
  for (const size of SIZE) for (const seed of [1, 7]) { const was = generateMap(seed, size); expect(mapOf(seed, size)).toEqual(was); expect(mapOf(seed, size, OPEN, 3)).toEqual(was); }
  const duel = new Sim(7, [{ name: "A" }, { name: "B" }], undefined, undefined, undefined, "utgard"); expect([duel.map.land, duel.map.passes, duel.map.doors]).toEqual([OPEN, [], []]);
  expect(hold().map).toEqual(generateMap(7)); expect([...Object.keys(LANDS), "Utgard", "", "constructor", null, undefined, ["utgard"]].map(isLand)).toEqual([true, true, true, true, ...Array(6).fill(false)]);
});

test("the commander, the first factory and new units face the first way in, also from the middle of the map", () => {
  for (const land of MADE) for (const seed of [3, 7, 42]) {
    const s = hold(land, 3, seed, "big"), b = s.commander(0)!, [p] = s.map.passes, turn = (a: number, to: number) => Math.abs(Math.atan2(Math.sin(a - to), Math.cos(a - to))), way = Math.atan2(p!.x - b.x, p!.z - b.z), f = s.units.find((u) => u.def.id === "land_factory_2")!;
    expect([land, seed, turn(b.heading, way) < 0.01, turn(Math.atan2(f.x - b.x, f.z - b.z), way) < 1]).toEqual([land, seed, true, true]);
    s.issue(0, { c: "produce", factory: f.id, def: "engineer_2", count: 1 }); let made; for (let i = 0; i < 1200 && !made; i++) { s.players[0]!.metal = s.players[0]!.energy = 900; s.step(); made = s.units.find((u) => u.def.id === "engineer_2"); }
    expect([land, seed, turn(Math.atan2(made!.x - f.x, made!.z - f.z), way) < 1.3]).toEqual([land, seed, true]);
  }
});

test("waves come in at the doors of the land, and walk to the base through its ways in", () => {
  for (const land of MADE) {
    const s = hold(land, 3), home = s.map.starts[0]!, seen = new Set<number>(); expect(doors(s.map, 3)).toEqual(s.map.doors);
    for (const d of s.map.doors) expect(s.nav.field(s.nav.nearestFree(home.x, home.z)).dist[s.nav.cell(d.x, d.z)]!).toBeLessThan(INF);
    while (s.tick < 4200) { const b = s.commander(0)!; b.hp = b.def.hp; s.step(); s.fx.length = 0; for (const u of s.units) if (u.owner === 1) s.map.passes.forEach((p, i) => { if (d2(p, u) < 100) seen.add(i); }); }
    expect([land, seen.size]).toEqual([land, 3]);
  }
});

test("the waves keep to a way in of their own when towers stand in it and another is about as near", () => {
  for (const [ways, seed] of [[2, 15], [3, 8]] as const) {
    const s = hold("bifrost", ways, seed), ai = new SkirmishAI(s, 0, "normal"), from = new Map<number, number>(), went = s.map.doors.map(() => [0, 0, 0].slice(0, ways)); let walkers: Unit[] = [];
    s.watch = (h) => { if (h.e === "wave") for (const u of s.units) if (u.owner === 1 && !from.has(u.id)) { from.set(u.id, s.map.doors.reduce((a, d, i) => (d2(d, u) < d2(s.map.doors[a]!, u) ? i : a), 0)); if (u.def.cls === "ground") walkers.push(u); } };
    while (s.tick < 5000) { const b = s.commander(0)!; b.hp = b.def.hp; ai.tick(); s.step(); s.fx.length = 0; walkers = walkers.filter((u) => { const p = s.map.passes.findIndex((q) => d2(q, u) < 110); if (p >= 0) went[from.get(u.id)!]![p]!++; return p < 0 && !u.dead; }); }
    expect([ways, seed, went.map((to, k) => to.map((n, i) => (i === k ? n > 0 : n)))]).toEqual([ways, seed, went.map((to, k) => to.map((_, i) => (i === k ? true : 0)))]);
  }
});

/** One wave and no other, and nobody but a commander who does not fall against it. `look` is told after every step of all on foot, each with its own way in. */
function march(land: LandName, ways: Ways, seed: number, n: number, ticks: number, look: (u: Unit, k: number, s: Sim) => void, first: (s: Sim) => void = () => {}): void {
  const s = hold(land, ways, seed, "bare"), w = s.waves!, boss = s.commander(0)!; first(s); w.n = n - 1; s.tick = w.next; w.step(); w.n = 1000;
  const walk = s.units.filter((u) => u.owner === 1 && u.def.cls === "ground").map((u) => [u, s.map.roads[s.nav.cell(u.x, u.z)]!] as const);
  for (let t = 0; t < ticks; t++) { boss.hp = boss.def.hp; s.step(); s.fx.length = 0; for (const [u, k] of walk) if (!u.dead) look(u, k, s); }
}

test("those on foot are sent to their own way in and then to the base, or straight there when there is only one, and all others straight to where they go", () => {
  for (const land of MADE) for (const [ways, all] of [[1, ["home"]], [3, ["0 home", "1 home", "2 home"]]] as const) {
    const s = hold(land, ways), w = s.waves!, home = s.map.starts[0]!, said = new Set<string>(), air: number[] = []; w.n = 4; s.tick = w.next; w.step();
    for (const u of s.units) if (u.owner === 1) { if (u.def.cls === "air") air.push(u.orders.length); else said.add(u.orders.map((o) => (o.t !== "attackMove" ? o.t : d2({ x: o.fx!, z: o.fz! }, home) < 1 ? "home" : String(s.map.passes.findIndex((p) => d2(p, { x: o.fx!, z: o.fz! }) + d2(p, o) < 1)))).join(" ")); }
    expect([land, ways, [...said].sort(), new Set(air)]).toEqual([land, ways, [...all], new Set([1])]);
  }
});

test("one who is behind the line goes on to the base from there, whichever way it came in and whatever it fought on the way", () => {
  for (const land of MADE) for (const by of [0, 1]) {
    const s = hold(land, 2, 7, "bare"), w = s.waves!, home = s.map.starts[0]!, p = s.map.passes[by]!, k = 1 - 60 / d2(p, home); w.n = 2; s.tick = w.next; w.step();
    const u = s.units.find((v) => v.owner === 1 && v.def.cls === "ground" && s.map.roads[s.nav.cell(v.x, v.z)] === 0)!; for (const v of s.units) if (v !== u && v.owner === 1) v.dead = true;
    const own = s.map.passes[0]!, out = 1 + 200 / d2(own, home); u.x = home.x + (own.x - home.x) * out; u.z = home.z + (own.z - home.z) * out; s.step(); expect([land, by, u.orders.length]).toEqual([land, by, 2]); // still before it
    u.x = home.x + (p.x - home.x) * k; u.z = home.z + (p.z - home.z) * k; const from = d2(u, home); let far = 0, near = Infinity;
    if (by) s.over = { winner: 1 } as never; // they are drawn for a while after the end too
    for (let i = 0; i < 150; i++) { u.hp = u.def.hp; s.step(); s.fx.length = 0; far = Math.max(far, d2(u, home) - from); near = Math.min(near, d2(u, home)); }
    expect([land, by, far < 20, near < from - 100, u.orders.length]).toEqual([land, by, true, true, 1]);
  }
});

test("nobody in a big wave stands about before a way in, or is taken as lost there", () => {
  for (const [land, seed] of [["midgard", 1], ["utgard", 3]] as const) {
    const at = new Map<Unit, { x: number; z: number; still: number }>(), slow = new Set<number>(), lost = new Set<number>(); let all = 0;
    march(land, 3, seed, 20, 450, (u, _, s) => {
      if (s.map.roads[s.nav.cell(u.x, u.z)]! < 0) return;
      if (u.orders[0]?.t === "move") lost.add(u.id);
      const q = at.get(u); if (!q || d2(q, u) > 20 || u.target) at.set(u, { x: u.x, z: u.z, still: 0 }); else if (++q.still > 40) slow.add(u.id);
      all = at.size;
    });
    expect([land, all > 350, slow.size, lost.size]).toEqual([land, true, 0, 0]);
  }
}, 20_000);

test("a direction still comes in when its own way in is closed with buildings, or all are, or somebody has built in the middle of it", () => {
  const shut = (k: number, wide: number) => (s: Sim) => {
    const p = s.map.passes[k]!, home = s.map.starts[0]!, r = d2(p, home), c = (p.x - home.x) / r, z = (p.z - home.z) / r;
    for (const def of ["solar", "radar"] as const) for (let i = 0; i < s.map.blocked.length; i++) { // the small ones fill what the large ones leave
      const m = s.nav.center(i), x = m.x - home.x, y = m.z - home.z, at = s.snap(def, m.x, m.z); if (x * c + y * z > 0 && Math.abs(x * c + y * z - r) < 24 && Math.abs(y * c - x * z) < wide && s.canPlace(def, at.x, at.z)) s["raise"](def, 0, at.x, at.z, 1);
    }
  };
  for (const [what, first] of [["own", shut(0, 170)], ["all", (s: Sim) => { shut(0, 170)(s); shut(1, 170)(s); }], ["middle", shut(0, 30)]] as const) {
    const to = new Map<number, boolean>(); let closed = false;
    march("bifrost", 2, 7, 6, 900, (u, k, s) => { if (k === 0 && !to.get(u.id)) to.set(u.id, s.map.roads[s.nav.cell(u.x, u.z)]! < 0); }, (s) => { first(s); const f = s.nav.field(s.nav.cell(s.map.starts[0]!.x, s.map.starts[0]!.z)), d = s.map.doors[1]!; closed = f.dist[s.nav.cell(d.x, d.z)]! >= INF; });
    expect([what, closed, to.size > 20, [...to.values()].every(Boolean)]).toEqual([what, what === "all", true, true]);
  }
});

test("the script puts its towers behind every way in, when it has metal over for any", () => {
  for (const land of MADE) {
    const s = hold(land, 2), ai = new SkirmishAI(s, 0, "normal"), home = s.map.starts[0]!; while (s.tick < 4500 && !s.over) { const b = s.commander(0)!; b.hp = b.def.hp; ai.tick(); s.step(); s.fx.length = 0; }
    const towers = s.units.filter((u) => u.owner === 0 && u.def.weapon && u.def.weapon.hits !== "air" && u.def.cls === "building");
    for (const p of s.map.passes) expect([land, towers.some((u) => d2(u, p) < 260 && d2(u, home) < d2(p, home))]).toEqual([land, true]);
  }
});

test("with metal in store the script has two laser towers for every way in, however little it earns, and its bastions stand there too", () => {
  for (const land of MADE) for (const [def, earns, least] of [["laser_tower", 4, 2], ["bastion", 40, 1]] as const) {
    const s = hold(land, 2, 7, "big"), ai = new SkirmishAI(s, 0, "normal"), home = s.map.starts[0]!, p = s.players[0]!, at = new Map<string, At>(); for (const k of [-1, 0, 1]) s.spawn("engineer_2", 0, home.x + 80 * k, home.z - 90, 1);
    while (s.tick < 1200) { p.metal = p.energy = 900; p.incM = earns; ai.tick(); s.step(); s.fx.length = 0; for (const u of s.units) if (u.owner === 0) for (const o of u.orders) if (o.t === "build" && o.def === def) at.set(`${o.x},${o.z}`, o); }
    for (const w of s.map.passes) expect([land, def, [...at.values()].filter((o) => d2(o, w) < 260 && d2(o, home) < d2(w, home)).length >= least]).toEqual([land, def, true]);
  }
});

test("a model is told what is around its base and where one gets in, and on an ordinary map nothing of it", () => {
  const s = hold("bifrost", 2), at = s.map.passes.map((p) => sectorOf(p.x, p.z, s.map.size)), one = hold("utgard");
  expect(buildBrief(s, 0, "")).toContain(`The base lies behind water, and the only ways in on foot are at ${at.join(" and ")}. Towers behind those meet all but the aircraft.`);
  expect(buildBrief(one, 0, "")).toContain(`behind a mountain ridge, and the only way in on foot is at ${sectorOf(one.map.passes[0]!.x, one.map.passes[0]!.z, one.map.size)}. Towers behind that`);
  expect(buildBrief(hold(), 0, "")).not.toContain("on foot is at");
});

describe("a recording", () => {
  test.each([["utgard", 1, "normal", 4], ["bifrost", 2, "large", 5], ["midgard", 3, "normal", 6]] as const)("from %s can be played again to the same end", (land, ways, size, seed) => {
    const { faults, changed } = check(seed, 3600, undefined, undefined, size, "economy", ways, land) as { faults: string[]; changed?: boolean }; expect([faults, !!changed]).toEqual([[], false]);
  }, 60_000);

  const head = (waves?: object): Line => ({ tick: 0, e: "match", seed: 7, players: [{ name: "You" }, { name: "The waves" }], waves, outset: "economy" }) as unknown as Line, end = { tick: 5, e: "end" } as Line;
  test("says which land it was, and one from before there were any means an ordinary map", () => {
    const made = (waves: object) => stateOf(playAgain([head(waves), end])), five = (s: Sim) => { for (let i = 0; i < 5; i++) s.step(); return stateOf(s); };
    expect(made({ ways: 2, land: "midgard" })).toBe(five(hold("midgard", 2))); expect(made({ ways: 2 })).toBe(five(hold(OPEN, 2))); expect(made({ ways: 2 })).not.toBe(made({ ways: 2, land: "midgard" }));
    expect([landOf({}), landOf({ waves: {} }), landOf({ waves: { land: "utgard" } })]).toEqual([OPEN, OPEN, "utgard"]); expect(() => playAgain([head({ ways: 1, land: "atlantis" }), end])).toThrow("the land was “atlantis”");
  });

  test("is named and listed by its land, also when that is not one of ours", () => {
    expect([mapTag(7, "normal"), mapTag(7, "large"), mapTag(7, "normal", OPEN), mapTag(7, "normal", "utgard"), mapTag(7, "large", "bifrost")]).toEqual(["map7", "map7-large", "map7", "map7-utgard", "map7-large-bifrost"]);
    expect([mapCalled(7), mapCalled(7, "large", OPEN), mapCalled(7, "normal", "utgard"), mapCalled(7, "large", "midgard"), mapCalled(7, "normal", "atlantis")]).toEqual(["map 7", "map 7 (large)", "map 7 (Utgard)", "map 7 (large, Midgard)", "map 7 (atlantis)"]);
    expect([undefined, "large", "utgard", "large-utgard", "no-such", "no-such-utgard"].map((t) => { const { size, land } = untag(t); return [size, land]; })).toEqual([[undefined, undefined], ["large", undefined], [undefined, "utgard"], ["large", "utgard"], ["no-such", undefined], ["no-such", "utgard"]]);
    const log = (waves?: object) => [{ tick: 0, e: "match", started: "2026-12-31", version: "x", seed: 7, wait: false, types: {}, players: ["person", "waves"].map((who) => ({ name: who, who, incomeMul: 1 })), waves }].map((l) => JSON.stringify(l)).join("\n") + "\n";
    expect([glance(log({ ways: 1, land: "atlantis" }))?.land, glance(log({ ways: 1 }))?.land, glance(log())?.land]).toEqual(["atlantis", undefined, undefined]); expect(readLog(log({ ways: 1, land: 5 })).lines).toEqual([]);
  });
});
