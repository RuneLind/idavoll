import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { check, play } from "../scripts/check-recording.ts";
import { SkirmishAI } from "../src/ai/skirmish.ts";
import { alertFor } from "../src/audio/mix.ts";
import { buildBrief } from "../src/llm/brief.ts";
import { LlmCommander } from "../src/llm/commander.ts";
import { parsePlace, sectorOf } from "../src/llm/places.ts";
import { ROLES, TOP, howToTell, roleBrief, topBrief } from "../src/llm/role.ts";
import { playAgain, stateOf } from "../src/record/again.ts";
import { glance } from "../src/record/glance.ts";
import { readLog, waysOf, type Line } from "../src/record/log.ts";
import type { Recorder } from "../src/record/recorder.ts";
import { lifeOf, tell } from "../src/record/story.ts";
import { DEFS, DEF_IDS, type DefId, type OutsetName, type SizeName } from "../src/sim/defs.ts";
import { INF } from "../src/sim/nav.ts";
import { Sim } from "../src/sim/sim.ts";
import { RULES, WAYS, bring, byAir, doors, isWays, metalOf, special, withGiants, type Ways } from "../src/sim/waves.ts";
import { ahead, bestOf, counted, isMode, keep, left, mendHold, outcome, score, waves, type Hold, type Kind } from "../src/ui/waves.ts";
import { verb } from "../src/ui/names.ts";

const hold = (ways: Ways = 1, seed = 7, outset: OutsetName = "economy", size?: SizeName) => new Sim(seed, [{ name: "You" }, { name: "The waves" }], size, outset, ways);
const theirs = (s: Sim) => s.units.filter((u) => u.owner === 1 && !u.dead), run = (s: Sim, until: number, each = () => {}) => { while (s.tick < until && !s.over) { each(); s.step(); s.fx.length = 0; } return s; };
const text = (r: Recorder) => new TextDecoder().decode(r.log.from()), sum = (some: [DefId, number][], of: (id: DefId) => number = () => 1) => some.reduce((n, [id, c]) => n + c * of(id), 0);
/** What one brings in a match of `hold` that begins as it does when nothing is said. */
const comes = (n: number) => bring(n, RULES.most, "economy");
/** The commander cannot fall, so that the waves go on. */
const deathless = (s: Sim) => () => { const b = s.commander(0); if (b) b.hp = b.def.hp; };

describe("what a wave brings", () => {
  test("costs about what the rule says, and more than the one before", () => {
    for (let n = 1; n <= 20; n++) {
      const metal = sum(bring(n, Infinity), (id) => DEFS[id].metal);
      expect([n, Math.abs(metal - metalOf(n)) <= Math.max(150, metalOf(n) * 0.12)]).toEqual([n, true]);
      if (n > 1) expect([n, metalOf(n) > metalOf(n - 1)]).toEqual([n, true]);
    }
    expect([metalOf(1), Math.round(metalOf(10)), Math.round(metalOf(16) / metalOf(15) / (16 / 15) ** RULES.grows * 100)]).toEqual([200, 10024, 110]);
  });

  test("is bigger at first for whoever begins with an economy, as much as the rule says, and the same from number 5 on", () => {
    for (const [outset, more] of [["economy", 150], ["big", 1000]] as const) {
      expect([1, 2, 3, 4, 5].map((n) => Math.round(10 * (metalOf(n, outset) - metalOf(n))) / 10)).toEqual([more, more * 0.75, more / 2, more / 4, 0]);
      for (let n = 1; n <= 40; n++) {
        const metal = sum(bring(n, Infinity, outset), (id) => DEFS[id].metal), worth = metalOf(n, outset);
        expect([n, Math.abs(metal - worth) <= Math.max(150, worth * 0.12), worth > metalOf(n - 1, outset) || n === 1]).toEqual([n, true, true]);
        if (n > 4) expect([n, bring(n, 1000, outset)]).toEqual([n, bring(n)]);
      }
      const s = run(hold(1, 7, outset), 1801); expect(s.waves!.n).toBe(1); // what comes is what the rule says, and so is what the panel said before
      expect(sum(theirs(s).map((u) => [u.def.id, 1]), (id) => DEFS[id].metal)).toBe(sum(bring(1, 1000, outset), (id) => DEFS[id].metal)); expect(s.waves!.coming).toEqual(bring(2, 1000 - s.waves!.left, outset));
    }
    expect(bring(3, 1000, "bare")).toEqual(bring(3));
    const metal = (outset: OutsetName) => sum(bring(2, 15, outset), (id) => DEFS[id].metal); expect([metalOf(2, "big") - metal("big") < 150, metal("big") - metal("bare") > 500]).toEqual([true, true]); // when there is little room too
  });

  test("brings giants from number 10 on, and never many more than the last one that walked", () => {
    const giants = (n: number) => sum(bring(n).filter(([id]) => id === "fenrir" || id === "jotun")), walk = Array.from({ length: 31 }, (_, i) => i + 10).filter((n) => !byAir(n));
    expect(walk.slice(0, 13).map(giants)).toEqual([1, 1, 1, 1, 1, 2, 2, 3, 3, 4, 5, 6, 7]); expect([1, 4, 9, 15].map(giants)).toEqual([0, 0, 0, 0]);
    walk.slice(1).forEach((n, i) => { const now = giants(n), last = giants(walk[i]!); expect([n, now >= last, now <= last + Math.max(1, last * 0.4)]).toEqual([n, true, true]); });
  });

  test("has aircraft at 5, 15 and 25, and giants in all others from 10 on, with the first Jotun in 17", () => {
    const all = Array.from({ length: 40 }, (_, i) => i + 1), has = (id: DefId) => all.filter((n) => bring(n).some(([d]) => d === id));
    expect([all.filter(byAir), all.filter(withGiants), withGiants(0)]).toEqual([[5, 15, 25, 35], all.filter((n) => n >= 10 && n % 10 !== 5), false]);
    expect([has("bomber"), has("fighter").slice(0, 3), has("fenrir"), has("jotun")]).toEqual([[5, 15, 25, 35], [5, 15, 25], all.filter(withGiants), all.filter((n) => n >= 17 && withGiants(n))]); // at 35 there is no room for the fighters
    expect([has("flak"), has("heavy_flak").includes(11), has("flak").includes(5)]).toEqual([[3, 4, 6, 7, 8, 9, 10], true, false]);
  });

  test("is half Draugrs by metal, after the giants and but for the waves by air", () => {
    const count = (n: number) => Object.fromEntries(bring(n)) as Partial<Record<DefId, number>>;
    expect([1, 4, 8, 10, 18, 20].map((n) => count(n).draugr)).toEqual([3, 35, 114, 109, 401, 612]); expect(count(1)).toEqual({ draugr: 3, raider: 1 }); expect([count(10).fenrir, count(20).fenrir, count(20).jotun, count(5).draugr]).toEqual([1, 3, 1, undefined]);
  });

  test("when there is no room comes as fewer and heavier ones for the same metal, and when there is none for those, the cheapest stay away", () => {
    const metal = (some: [DefId, number][]) => sum(some, (id) => DEFS[id].metal);
    for (let n = 1; n <= 60; n++) for (const room of [0, 1, 7, 40, 150, 400, 999, 1000]) { // it is either what the rule says it is worth, or as many as there is room for
      const some = bring(n, room), full = sum(some) === room, worth = Math.abs(metal(some) - metalOf(n)) <= Math.max(150, metalOf(n) * 0.12); expect([n, room, sum(some) <= room, full || worth]).toEqual([n, room, true, true]);
    }
    for (const [n, room] of [[8, 100], [18, 400], [21, 1000], [22, 1000], [28, 1000], [29, 1000]] as const) expect([n, room, sum(bring(n, room)) > room * 0.6, sum(bring(n, room)) <= room, Math.abs(metal(bring(n, room)) - metalOf(n)) < metalOf(n) * 0.03]).toEqual([n, room, true, true, true]);
    expect(bring(10, 1)).toEqual([["fenrir", 1]]);
    expect(bring(12, 5).every(([id]) => DEFS[id].metal >= DEFS.heavy_flak.metal)).toBe(true);
    expect(bring(4, -3)).toEqual([]);
  });
});

describe("where they come from", () => {
  test.each(["normal", "large"] as const)("is a place in each corner from which one can walk to the base, on a %s map", (size) => {
    for (const seed of [1, 7, 42, 125]) {
      const s = hold(3, seed, "bare", size), { world } = s.map.size, home = s.map.starts[0]!, corners = [s.map.starts[1]!, { x: world - home.x, z: home.z }, { x: home.x, z: world - home.z }];
      expect(s.waves!.doors).toEqual(doors(s.map, 3));
      s.waves!.doors.forEach((d, i) => {
        const cell = s.nav.cell(d.x, d.z);
        expect([seed, i, s.nav.blocked(cell), s.nav.field(s.nav.nearestFree(home.x, home.z), cell).dist[cell]! < 1e8, Math.hypot(d.x - corners[i]!.x, d.z - corners[i]!.z) < world / 4]).toEqual([seed, i, false, true, true]);
      });
      expect(WAYS.map((w) => doors(s.map, w))).toEqual([1, 2, 3].map((w) => s.waves!.doors.slice(0, w)));
    }
  });
  test("is one, two or three corners", () => { expect([1, 2, 3, 0, 4, 1.5, "1", null, undefined].map(isWays)).toEqual([true, true, true, ...Array(6).fill(false)]); });
});

describe("a match against waves", () => {
  test("begins with one base, and nothing at all for the other side", () => {
    for (const outset of ["bare", "economy", "big"] as const) {
      const s = hold(1, 7, outset), duel = new Sim(7, [{ name: "A" }, { name: "B" }], undefined, outset), mine = (m: Sim) => m.units.filter((u) => u.owner === 0).map((u) => [u.def.id, u.x, u.z]);
      expect([theirs(s).length, s.commander(1), s.over]).toEqual([0, undefined, null]); expect(mine(s)).toEqual(mine(duel)); s.step(); expect([s.over, duel.waves]).toEqual([null, null]);
    }
  });

  test("goes on when the last wave is not beaten, brings each on time and stands them on free ground", () => {
    const s = hold(2), safe = deathless(s), came: [number, number, number][] = [];
    s.watch = (h) => { if (h.e !== "wave") return; came.push([s.tick, h.n, h.units.length]); for (const u of h.units) if (u.def.cls === "ground") expect([h.n, u.id, s.nav.blocked(s.nav.cell(u.x, u.z))]).toEqual([h.n, u.id, false]); };
    run(s, 4300, safe);
    expect(came.map(([t, n]) => [t, n])).toEqual([[1800, 1], [2400, 2], [3000, 3], [3600, 4], [4200, 5]]);
    expect(came.map(([, , c]) => c)).toEqual([1, 2, 3, 4, 5].map((n) => sum(comes(n))));
    expect([s.waves!.n, s.waves!.held, s.waves!.next, s.waves!.left]).toEqual([5, 4, 4800, theirs(s).length]);
  });

  test("sends them from every corner, each about as many", () => {
    const s = hold(3); let by: number[] = [];
    s.watch = (h) => { if (h.e === "wave" && h.n === 4) by = s.waves!.doors.map((d) => h.units.filter((u) => Math.hypot(u.x - d.x, u.z - d.z) < 300).length); };
    run(s, 3601, deathless(s)); const n = sum(comes(4)); expect([by.reduce((a, b) => a + b), Math.max(...by) - Math.min(...by)]).toEqual([n, n % 3 ? 1 : 0]);
  });

  test("is over when the commander falls, and only the waves that were followed by another count as held", () => {
    const s = hold(1, 7, "bare"); run(s, 30_000);
    expect([s.over?.winner, s.waves!.n > 1, s.waves!.held]).toEqual([1, true, s.waves!.n - 1]);
    const n = s.waves!.n; for (let i = 0; i < 700; i++) s.step(); expect(s.waves!.n).toBe(n);
    expect(hold().waves!.held).toBe(0);
  });

  test("has the side that holds told of each wave, and gives the ones who come no news", () => {
    const s = hold(), heard: string[] = []; const live = deathless(s); run(s, 2401, () => { live(); heard.push(...s.players[0]!.news.splice(0).filter((n) => n.kind === "wave").map((n) => n.text)); });
    heard.push(...s.players[0]!.news.filter((n) => n.kind === "wave").map((n) => n.text)); expect(heard).toEqual(["Wave 1 is here", "Wave 2 is here"]);
    expect(s.players[1]!.news.filter((n) => n.kind === "wave")).toEqual([]); expect(alertFor({ kind: "wave" })).toBe("warning");
  });

  test("has none in a match of two sides, which both begin with a base", () => {
    const s = new Sim(7, [{ name: "A" }, { name: "B" }], "normal", "economy"), kinds = (side: number, of = s) => of.units.filter((u) => u.owner === side && !u.dead).map((u) => u.def.id).sort();
    expect([s.waves, kinds(1), kinds(1).length > 5, kinds(1, hold())]).toEqual([null, kinds(0), true, []]);
    run(s, RULES.first + 2); expect([s.waves, kinds(1), s.players[0]!.news.some((n) => n.kind === "wave")]).toEqual([null, kinds(0), false]);
  });

  test("keeps the script's army at home", () => {
    const s = hold(), ai = new SkirmishAI(s, 0, "normal"); expect(ai["waveAt"]).toBe(Infinity); expect(new SkirmishAI(new Sim(7, [{ name: "A" }, { name: "B" }]), 0, "normal")["waveAt"]).toBeLessThan(10_000);
  });
});

describe("those who come", () => {
  /** A closed square of fabricators around the base, 13 cells to each side of its middle. */
  const ring = (s: Sim) => {
    const [col, row] = [s.map.starts[0]!.x, s.map.starts[0]!.z].map((v) => Math.floor(v / 16)) as [number, number], R = 13;
    for (let r = -R - 1; r < R + 1; r += 2) for (let c = -R - 1; c < R + 1; c += 2) if (Math.max(Math.abs(r + 0.5), Math.abs(c + 0.5)) > R - 1.5)
      for (const [dr, dc] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1]] as const) { const x = (col + c + dc + 1) * 16, z = (row + r + dr + 1) * 16; if (s.canPlace("fabricator", x, z)) s["raise"]("fabricator", 0, x, z, 1); }
  };
  const shut = (s: Sim) => { const b = s.commander(0)!, d = s.waves!.doors[0]!; return s.nav.field(s.nav.cell(b.x, b.z)).dist[s.nav.cell(d.x, d.z)]! >= INF; };

  // on 125 those who come see a building on a cliff that they cannot get near enough to
  test.each([101, 125])("break a base with no way in on map %i, also with no aircraft among them", (seed) => {
    const s = hold(1, seed); ring(s); s.step(); expect(shut(s)).toBe(true);
    run(s, 4100); // the first aircraft come at 4200
    expect(!!s.over || !shut(s)).toBe(true);
  });

  test("and stand idle outside a base with no way in go for the last free place before it, and with a way in for the nearest building", () => {
    for (const closed of [true, false]) {
      const s = hold(1, 101); if (closed) ring(s); run(s, 1801); const [u] = theirs(s); u!.orders = []; u!.target = 0; expect(shut(s)).toBe(closed);
      run(s, 1851); const o = u!.orders[0] as { t: string; fx: number; fz: number }, near = Math.min(...s.units.filter((v) => v.owner === 0).map((v) => Math.hypot(v.x - o.fx, v.z - o.fz)));
      expect([closed, o.t, s.nav.blocked(s.nav.cell(o.fx, o.fz)), near < 1, near < 40]).toEqual([closed, "attackMove", !closed, !closed, true]); // fx, fz: the place they were sent to, which is no free one in a building
    }
  });

  test("come beside a building that stands where they would, and not in it", () => {
    const cells = (s: Sim) => { let at: number[] = []; s.watch = (h) => { if (h.e === "wave") at = h.units.map((u) => s.nav.cell(u.x, u.z)); }; run(s, 3601, deathless(s)); expect(s.waves!.n).toBe(4); return at; };
    const free = cells(hold()), s = hold(), d = s.waves!.doors[0]!, at = s.findPlacement("silo", d.x, d.z)!, silo = (s["raise"]("silo", 0, at.x, at.z, 1), s.units.at(-1)!), keep = () => { silo.hp = silo.def.hp; };
    expect(free.some((c) => silo.cells!.includes(c))).toBe(true); const pushed: number[] = [];
    s.watch = (h) => { if (h.e === "wave" && h.n === 4) pushed.push(...h.units.map((u) => s.nav.cell(u.x, u.z))); }; run(s, 3601, () => { keep(); deathless(s)(); });
    expect([pushed.length, pushed.some((c) => silo.cells!.includes(c))]).toEqual([free.length, false]);
  });

  test("by air go for buildings, eight for each, those farthest out first, and none for the commander", () => {
    const s = hold(), home = s.map.starts[0]!, w = s.waves!; w.n = 14; s.tick = w.next; w.step();
    const air = theirs(s).filter((u) => u.def.cls === "air").map((u) => { const o = u.orders[0] as { t: string; fx: number; fz: number }; return `${o.t} ${o.fx} ${o.fz}`; });
    const out = s.units.filter((u) => u.owner === 0 && u.def.cls === "building").sort((a, b) => Math.hypot(b.x - home.x, b.z - home.z) - Math.hypot(a.x - home.x, a.z - home.z));
    expect([air.length, out.length]).toEqual([55, 7]); expect(air).toEqual(air.map((_, i) => { const b = out[Math.floor(i / 8)]!; return `attackMove ${b.x} ${b.z}`; }));
  });

  test("are never more than the most there may be, counting those already there", () => {
    const s = hold(); run(s, 1799); const d = s.waves!.doors[0]!; for (let i = 0; i < RULES.most - 1; i++) s.spawn("raider", 1, d.x, d.z, 1);
    expect(s.waves!.coming).toEqual([["raider", 1]]); s.spawn("raider", 1, d.x, d.z, 1); expect(s.waves!.coming).toEqual([]);
  });

  test("as Draugrs leave no wreck, and nobody can make one", () => {
    const s = hold(), b = s.commander(0)!, wrecks = (id: DefId) => { const n = s.wrecks.size; s["kill"](s.spawn(id, 1, b.x + 100, b.z, 1), 0); return s.wrecks.size - n; };
    expect([wrecks("draugr"), wrecks("raider")]).toEqual([0, 1]);
    const at = s.findPlacement("land_factory", b.x + 90, b.z)!, f = s.spawn("land_factory", 0, at.x, at.z, 1); s.issue(0, { c: "produce", factory: f.id, def: "draugr", count: 1 }); expect(f.queue).toEqual([]);
  });

  test("go on to the next building when they have nothing to do", () => {
    const s = hold(), far = (v: { x: number; z: number }) => Math.hypot(v.x - u!.x, v.z - u!.z); run(s, 1801); const [u] = theirs(s); u!.orders = []; u!.target = 0;
    const [near] = s.units.filter((v) => v.owner === 0 && v.def.cls === "building").sort((a, b) => far(a) - far(b)); run(s, 1851); expect(u!.orders[0]).toMatchObject({ t: "attackMove", x: near!.x, z: near!.z });
  });

  test("who get nowhere and have nothing to shoot at walk to the commander", () => {
    const s = hold(); run(s, 1999); const [u] = theirs(s), cage = { x: u!.x, z: u!.z }, pin = () => { u!.x = cage.x; u!.z = cage.z; };
    run(s, 2202, pin); expect([u!.orders[0]?.t, s.waves!.was.has(u!.id)]).toEqual(["move", true]);
  });

  test("and have something to shoot at stay when it is within range, and walk on when they only see it", () => {
    const { range } = DEFS.raider.weapon!, { vision } = DEFS.raider; expect(range + 60).toBeLessThan(vision);
    for (const [off, t] of [[60, "attackMove"], [range + 40, "move"]] as const) {
      const s = hold(); run(s, 1999); const u = theirs(s).find((v) => v.def.id === "raider"), cage = { x: u!.x, z: u!.z }; let mark: Sim["units"][number] | undefined;
      s["raise"]("silo", 0, cage.x + off, cage.z, 1); mark = s.units.at(-1)!;
      run(s, 2202, () => { u!.x = cage.x; u!.z = cage.z; mark!.hp = mark!.def.hp; if (s.tick === 2199) u!.target = mark!.id; });
      expect([off, u!.orders[0]?.t]).toEqual([off, t]);
    }
  });
});

describe("its recording", () => {
  test.each([[1, "normal", 4], [3, "large", 5]] as const)("from %i corners on a %s map can be played again to the same end, and does not change the match", (ways, size, seed) => {
    const { faults, changed } = check(seed, 5000, undefined, undefined, size, "economy", ways) as { faults: string[]; changed?: boolean }; expect([faults, !!changed]).toEqual([[], false]);
  }, 60_000);

  const recorded = (() => { let r: { sim: Sim; log: string } | undefined; return () => (r ??= (() => { const { sim, rec } = play(4, 3100, true, undefined, "normal", "economy", 2); return { sim, log: text(rec!) }; })()); })();
  const lines = () => readLog(recorded().log).lines as Line[];

  test("is compared by where those who come were at the last look too, for that decides who is lost", () => {
    const s = hold(), was = stateOf(s); s.waves!.was.set(1, { x: 5, z: 5 }); const set = stateOf(s); s.waves!.was.set(1, { x: 5, z: 6 }); expect(new Set([was, set, stateOf(s)]).size).toBe(3);
  });

  test("tells the list the number of the last wave, and the graphs what each was worth", () => {
    const { log } = recorded(), s = tell(readLog(log)), { times, values } = s.graphs, at = (sec: number) => values[2]![1]![times.indexOf(sec)]; expect([glance(log)?.waves, glance(text(play(4, 50, true).rec!))?.waves]).toEqual([3, undefined]);
    expect([at(178), at(182)]).toEqual([0, sum(comes(1), (id) => DEFS[id].metal)]);
  });

  test("says that it was against waves, what came in each and where, and none of their orders", () => {
    const [head, ...rest] = lines() as [Extract<Line, { e: "match" }>, ...Line[]], came = rest.filter((l) => l.e === "wave");
    expect([head.waves, head.players.map((p) => p.who)]).toEqual([{ ways: 2, land: "open" }, ["script", "waves"]]);
    expect(came.map((l) => [l.tick, l.n, l.side, l.units.length])).toEqual([1, 2, 3].map((n) => [RULES.first + (n - 1) * RULES.every, n, 1, sum(comes(n))]));
    expect(rest.some((l) => l.e === "command" && l.side === 1)).toBe(false);
  });

  test("of a match with two bases has nothing of this", () => { const { rec } = play(4, 50, true); expect(text(rec!)).not.toContain('"waves"'); });

  test("from a number of directions this game does not have is refused", () => {
    expect([waysOf({}), waysOf({ waves: { ways: 3 } })]).toEqual([undefined, 3]); expect(() => waysOf({ waves: { ways: 4 } })).toThrow("waves came from 4 directions");
    const [head, ...rest] = lines(); expect(() => playAgain([{ ...head, waves: { ways: 9 } } as Line, ...rest])).toThrow("9 directions");
  });

  test("tells its reader how many came, and of a unit with which", () => {
    const { log } = recorded(), s = tell(readLog(log)), first = lines().find((l) => l.e === "wave") as Extract<Line, { e: "wave" }>, u = first.units[0]!;
    expect([s.waves, tell(readLog(text(play(4, 50, true).rec!))).waves]).toEqual([3, undefined]);
    expect(lifeOf(s, u.id).map((l) => l.text)[0]).toBe(`Came with wave 1 in ${sectorOf(u.x, u.z, s.size)}`);
  });

  test("shows in the list how many were held, or how far it got", () => {
    expect([outcome(10, true, false), outcome(2, true, false), outcome(1, true, false), outcome(0, true, false), outcome(5, false, true), outcome(0, false, true), outcome(5, false, false)]).toEqual(["Held 9 waves", "Held 1 wave", "Held 0 waves", "Held 0 waves", "Left in wave 5", "Left before the first wave", "The time was up in wave 5"]);
  });
});

describe("a model that holds out", () => {
  const s = hold(2), at = s.waves!.doors.map((d) => sectorOf(d.x, d.z, s.map.size)), all = [buildBrief(s, 0, ""), topBrief(s, 0, ROLES, ""), ...ROLES.flatMap((r) => [roleBrief(s, 0, r, ROLES, TOP), roleBrief(s, 0, r, ROLES, null, "")])];

  test("is told what the match is about, and never to go for an enemy base or commander", () => {
    for (const b of all) {
      expect(b).toContain(`Waves of enemies come in from ${at.join(" and ")}: the first after 3 minutes, and then one every minute, `); expect(b).toContain("what counts is how many waves the side has held by then: one is held when the next comes");
      for (const not of ["estroy the enemy commander", "enemy commander is destroyed", "Enemy base starts at", "Both sides begin", "away from the enemy", "taunt", "their factories", "factories of the enemy", "where to attack", "attack when it can win", "keep attacking when you are ahead", "opponent"]) expect([not, b.includes(not)]).toEqual([not, false]);
    }
    expect(all[1]).toContain("decide what the side goes for, where to meet the next wave, what the metal goes to first");
    const some = ROLES.slice(0, 2); expect([howToTell(some).includes("factories of the enemy"), howToTell(some, true).includes("follow the next wave")]).toEqual([true, true]);
  });

  test("knows what a Draugr is, which a model in a match with two bases is not told of", () => {
    for (const b of all) expect(b.split("\n").find((l) => l.startsWith("- draugr: "))).toMatch(/^- draugr: attacker that only comes in waves.*, leaves no wreck$/); for (const b of all) expect(b.split("\n").filter((l) => l.endsWith(", leaves no wreck")).map((l) => l.match(/^- (\w+):/)![1]!)).toEqual(DEF_IDS.filter((id) => id === "draugr" || DEFS[id].cls === "air"));
    const duel = new Sim(7, [{ name: "A" }, { name: "B" }]); for (const b of [buildBrief(duel, 0, ""), ...ROLES.map((r) => roleBrief(duel, 0, r, ROLES, null, ""))]) expect(b).not.toContain("draugr");
  });

  test("gets the last wave and the next in its report", () => {
    const m = hold(2); expect(new LlmCommander(m, 0).report()).toContain(`WAVES none so far, 0 of their units left. NEXT is number 1 in 180 s, from ${at.join(" and ")}: `);
    run(m, 3601, deathless(m)); expect(new LlmCommander(m, 0).report()).toMatch(/WAVES 4 so far, \d+ of their units left\. NEXT is number 5 in 60 s, with aircraft, from /);
    expect(new LlmCommander(new Sim(7, [{ name: "A" }, { name: "B" }]), 0).report()).not.toContain("WAVES");
  });

  test("can name the place they come from as the enemy base", () => { const p = parsePlace(s, 0, "enemy_base"), [d] = s.waves!.doors; expect(p && Math.hypot(p.x - d!.x, p.z - d!.z) < 1).toBe(true); });
});

describe("the page", () => {
  const g = globalThis as { localStorage?: unknown }, was = Object.getOwnPropertyDescriptor(g, "localStorage");
  let kept: Map<string, string>;
  beforeEach(() => { kept = new Map(); Object.defineProperty(g, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } }); });
  afterEach(() => { if (was) Object.defineProperty(g, "localStorage", was); else delete g.localStorage; });
  const kind: Kind = { seed: 7, size: "normal", land: "open", outset: "economy", ways: 1 };

  test("counts down to the next wave and says what it brings", () => {
    const s = hold(); expect(ahead(s)).toEqual({ when: "Wave 1 in 3:00", what: counted(comes(1)), soon: false });
    run(s, 1705); expect(ahead(s)).toMatchObject({ when: "Wave 1 in 0:10", soon: true });
    run(s, 3601, deathless(s)); expect(ahead(s)!.what).toStartWith("With aircraft: 6 Valkyries, "); s.waves!.n = 9; expect(ahead(s)!.what).toStartWith("With giants: 1 Fenrir, ");
    s.over = { winner: 1 } as never; expect(ahead(s)).toEqual({ when: "Held 8 waves", what: "", soon: false }); expect(ahead(new Sim(7, [{ name: "A" }, { name: "B" }]))).toBeNull();
    expect([waves(0), waves(1), waves(2), verb("The waves", "wins", "win")]).toEqual(["0 waves", "1 wave", "2 waves", "win"]);
  });

  test("says that a wave brings aircraft or giants only when there is room for them", () => {
    const s = hold(), w = s.waves!, d = w.doors[0]!, says = (n: number) => { w.n = n - 1; return [ahead(s)!.what, new LlmCommander(s, 0).report().split("\n").find((l) => l.startsWith("WAVES"))!.replace(/^.* s, | from .*$/g, "")]; };
    expect([says(5)[0]!.slice(0, 15), says(5)[1], says(10)[0]!.slice(0, 13)]).toEqual(["With aircraft: ", "with aircraft,", "With giants: "]);
    for (let i = 0; i < RULES.most - 5; i++) s.spawn("raider", 1, d.x, d.z, 1); // room for five
    expect([w.coming.some(([id]) => DEFS[id].cls === "air"), says(25)[0]!.startsWith("With"), says(25)[1]!.includes("aircraft")]).toEqual([false, false, false]); expect(says(10)[0]).toStartWith("With giants: 1 Fenrir, ");
    for (let i = 0; i < 5; i++) s.spawn("raider", 1, d.x, d.z, 1); expect([says(10)[0], says(5)[0]]).toEqual(["", ""]);
  });

  test("has the right word for every wave, whatever room there is", () => {
    const wrong: string[] = [], s = hold(), report = new LlmCommander(s, 0), seen = new Set<string>();
    for (let n = 1; n <= 60; n++) for (let room = 0; room <= RULES.most; room++) {
      const some = bring(n, room), of = (ids: DefId[]) => some.some(([id]) => ids.includes(id)), is = of(["bomber", "fighter"]) ? "aircraft" : of(["fenrir", "jotun"]) ? "giants" : undefined; if (special(some) !== is) wrong.push(`${n} ${room}`); seen.add(`${is}`);
    }
    expect([wrong, [...seen].sort()]).toEqual([[], ["aircraft", "giants", "undefined"]]);
    for (const [n, panel, told] of [[4, "", ""], [5, "With aircraft: ", " with aircraft,"], [10, "With giants: ", ""], [20, "With giants: ", ""], [35, "With aircraft: ", " with aircraft,"]] as const) {
      s.waves!.n = n - 1; expect([n, ahead(s)!.what.startsWith(panel || counted(comes(n))), report.report().match(/NEXT is number \d+ in -?\d+ s,(.*) from /)![1]]).toEqual([n, true, told]);
    }
  });

  test("nowhere says that a wave comes by air, for more than half of such a wave walks", async () => {
    const read = (f: string) => Bun.file(new URL(`../${f}`, import.meta.url)).text(), army = bring(5), up = army.filter(([id]) => DEFS[id].cls === "air").reduce((n, [, k]) => n + k, 0), all = army.reduce((n, [, k]) => n + k, 0), giants = (n: number) => Object.fromEntries(bring(n));
    expect(up / all).toBeLessThan(0.5); for (const n of [5, 15, 25]) { const metal = (air: boolean) => sum(bring(n).filter(([id]) => !air || DEFS[id].cls === "air"), (id) => DEFS[id].metal), part = metal(true) / metal(false); expect([n, part > 0.4, part < 0.5]).toEqual([n, true, true]); }
    for (const f of ["src/main.ts", "src/ui/waves.ts", "src/llm/brief.ts", "src/llm/commander.ts", "README.md"]) expect([f, /come[s]? by air|"by air|"By air/.test(await read(f))]).toEqual([f, false]);
    expect(await read("README.md")).toContain(`${giants(10).fenrir} Fenrir in wave 10, the first Jotun in wave 17, and ${giants(20).fenrir} Fenrirs and ${giants(20).jotun} Jotun in wave 20`); expect(await read("README.md")).toContain(`${metalOf(1, "economy")} metal in the first with a small one and ${metalOf(1, "big").toLocaleString("en")} with a big one`); expect(await read("README.md")).toContain(" bring aircraft, for almost half their metal."); expect(await read("src/main.ts")).toContain(", each worth more than the last."); expect(buildBrief(hold(), 0, "")).toContain("Waves 5, 15, 25 and so on bring aircraft as well, ");
  });

  test("keeps the best for each map, size, start and number of directions, and never a worse one", () => {
    expect([bestOf(kind), keep(kind, 4), keep(kind, 9), keep(kind, 6), bestOf(kind)]).toEqual([undefined, undefined, 4, 9, 9]);
    for (const other of [{ seed: 8 }, { size: "large" }, { land: "utgard" }, { outset: "bare" }, { ways: 2 }] as Partial<Kind>[]) expect(bestOf({ ...kind, ...other })).toBeUndefined();
    expect([...kept]).toEqual([["idavoll.best", '{"map7 economy 1":9}']]); // the name it had before there were lands
    kept.set("idavoll.best", '{"map7 economy 1":"many"}'); expect(bestOf(kind)).toBeUndefined();
  });

  test("keeps what somebody has held who leaves, also right after the commander has fallen, but nothing of who has held none", async () => {
    const s = hold(), k = { ...kind, seed: 1234 }; s.waves!.n = 1; left(k, s); expect(bestOf(k)).toBeUndefined();
    s.waves!.n = 12; left(k, s); expect(bestOf(k)).toBe(11); s.waves!.n = 5; left(k, s); expect(bestOf(k)).toBe(11);
    s.waves!.n = 20; s.over = { winner: 1 } as never; left(k, s); expect(bestOf(k)).toBe(19); // the last screen, which keeps it too, comes a few seconds after the fall
    left(k, new Sim(7, [{ name: "A" }, { name: "B" }])); expect(bestOf(k)).toBe(19);
    const main = await Bun.file(new URL("../src/main.ts", import.meta.url)).text(); expect(main).toContain("  stop(): void { if (this.ctl.side >= 0) left(kindOf(this.s), this.sim); "); // not for who watches a script or a model
    expect(main).toContain('\nif (!isMode(setup.mode)) setup.mode = "duel";\nsetup.hold = mendHold(setup.hold, HOLD);\n');
    // The land that was chosen is the one in the preview, the match, the best score and the recording.
    for (const way of ["m = mapOf(setup.seed, setup.size, holding() ? setup.hold.land : OPEN, setup.hold.ways)", "hold ? s.hold.ways : undefined, s.hold.land);", "size: s.size, land: s.hold.land, outset: startOf(s), ways: s.hold.ways });", "size: this.sim.map.size.name, land: this.sim.map.land, players: ["]) expect(main).toContain(way);
  });

  test("starts with what is missing from an old or broken choice as it is for somebody new", () => {
    const usual: Hold = { side: { who: "you", level: "normal", model: "m", effort: "low", style: "", gap: 5 }, land: "utgard", ways: 1, outset: "economy" };
    for (const v of [null, undefined, "x", 3, [], {}]) expect(mendHold(v, usual)).toEqual(usual);
    expect(mendHold({ ways: 2, outset: "bare" }, usual)).toEqual({ ...usual, ways: 2, outset: "bare" });
    expect(mendHold({ side: null, ways: 4, outset: "huge" }, usual)).toEqual(usual); expect(mendHold({ side: { who: "script", level: "hard" }, ways: 3, outset: "big" }, usual)).toEqual({ side: { ...usual.side, who: "script", level: "hard" }, land: "utgard", ways: 3, outset: "big" });
    expect(["duel", "waves", "zzz", undefined, null].map(isMode)).toEqual([true, true, false, false, false]);
  });

  test("says at the end how many were held, and if that is the best", () => {
    const s = hold(); s.waves!.n = 10; s.tick = 7540;
    expect(score(s, "You", true)).toEqual({ title: "You held 9 waves", text: "Your commander fell in wave 10, after 12:34. It is your first score at this map with this start and one direction.", best: true });
    expect([score(s, "You", true, 7), score(s, "You", true, 9), score(s, "You", true, 12)].map((r) => [r.text.split(". ").slice(1).join(". "), r.best])).toEqual([["That is your best here. It was 7 before.", true], ["That is as many as your best here.", false], ["Your best here is 12.", false]]);
    expect(([2, 3] as const).map((ways) => { const v = hold(ways); v.waves!.n = 3; return score(v, "You", true).text.split(". ")[1]; })).toEqual(["It is your first score at this map with this start and two directions.", "It is your first score at this map with this start and three directions."]);
    expect(score(new Sim(7, [{ name: "You" }, { name: "W" }], undefined, "economy", 1, "utgard"), "You", true).text).toEndWith("It is your first score at this map with this land, start and one direction.");
    expect(score(s, "Script AI (hard)", false)).toEqual({ title: "Script AI (hard) held 9 waves", text: "Script AI (hard)'s commander fell in wave 10, after 12:34.", best: false });
    s.waves!.n = 0; expect(score(s, "You", true, 3)).toMatchObject({ title: "You held 0 waves", best: false }); expect(score(s, "You", true, 3).text).toStartWith("Your commander fell before the first wave");
  });
});
