import { describe, expect, test } from "bun:test";
import { check, play } from "../scripts/check-recording.ts";
import { SkirmishAI } from "../src/ai/skirmish.ts";
import { adviceFor, briefParts, buildBrief } from "../src/llm/brief.ts";
import { playAgain, stateOf } from "../src/record/again.ts";
import { outsetCalled, readLog } from "../src/record/log.ts";
import type { Recorder } from "../src/record/recorder.ts";
import { lifeOf, tell } from "../src/record/story.ts";
import { DEFS, OUTSETS, isOutset, type DefId, type OutsetName, type SizeName } from "../src/sim/defs.ts";
import { Sim, type Order, type Unit } from "../src/sim/sim.ts";

const duel = (outset?: OutsetName, seed = 7, size?: SizeName) => new Sim(seed, [{ name: "A" }, { name: "B" }], size, outset);
const buildings = (s: Sim, p: number) => s.units.filter((u) => u.owner === p && u.def.cls === "building"), ids = (us: Unit[]) => us.map((u) => u.def.id);
const text = (r: Recorder) => new TextDecoder().decode(r.log.from());
/** The same log with something else in its first line, or nothing at all. */
const begun = (log: string, outset?: unknown): string => { const at = log.indexOf("\n"), { outset: _, ...head } = JSON.parse(log.slice(0, at)); return JSON.stringify({ ...head, outset }) + log.slice(at); };

test("a match begins with only the commanders, unless one asks for more", () => {
  expect(duel().units.map((u) => u.def.id)).toEqual(["commander", "commander"]);
  expect(stateOf(duel("bare")) === stateOf(duel())).toBe(true);
  expect(["bare", "economy", "big", "Economy", "", "constructor", "__proto__", undefined, null, ["bare"]].map(isOutset)).toEqual([true, true, true, ...Array(7).fill(false)]);
});

describe("a small economy", () => {
  // 39 and 42 on a large map, 84 and 86 on a normal one: a place for a solar array is taken there, and it once came to stand on the commander
  test.each([["normal", [1, 2, 7, 84, 86, 160]], ["large", [6, 7, 39, 42]]] as const)("stands finished on legal places, turned half around for the other side, with room for the commanders, on a %s map", (size, seeds) => {
    for (const seed of seeds) {
      const s = duel("economy", seed, size), bare = duel("bare", seed, size), { world } = s.map.size, cells = new Set<number>(), [mine, theirs] = [buildings(s, 0), buildings(s, 1)];
      for (const us of [mine, theirs]) expect([seed, ids(us)]).toEqual([seed, ["mex", "mex", "mex", "solar", "solar", "solar", "solar"]]);
      expect([seed, theirs.map((u) => [u.x, u.z])]).toEqual([seed, mine.map((u) => [world - u.x, world - u.z])]);
      for (const u of [...mine, ...theirs]) {
        expect([seed, u.id, bare.canPlace(u.def.id, u.x, u.z), u.progress, u.hp]).toEqual([seed, u.id, true, 1, u.def.hp]);
        for (const c of u.cells!) { expect([seed, u.id, cells.has(c), s.nav.occupied[c]]).toEqual([seed, u.id, false, u.id]); cells.add(c); }
        const b = s.commander(u.owner)!; expect(Math.max(Math.abs(u.x - b.x), Math.abs(u.z - b.z)) - (u.def.size * 16) / 2).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test("is owned, mined and seen like one that was built, but does not count as built", () => {
    const s = duel("economy"), [p] = s.players, mines = buildings(s, 0).filter((u) => u.def.id === "mex");
    for (const u of mines) expect([s.spotOwner(u.spot!), s.canPlace("mex", u.x, u.z), s.sees(0, u), s.sees(1, u)]).toEqual([0, false, true, false]);
    expect([p!.ghosts.size, p!.metal, p!.energy]).toEqual([0, 900, 1000]);
    s.step();
    expect([p!.incM, p!.incE, p!.stats.built, p!.news.length].map((v) => Math.round(v))).toEqual([2 + 3 * 3, 30 + 4 * 20, 0, 0]);
    s["kill"](mines[0]!, 1, null as never); expect([s.spotOwner(mines[0]!.spot!), s.canPlace("mex", mines[0]!.x, mines[0]!.z)]).toEqual([undefined, true]);
  });

  test("gives the energy that one land factory takes, whatever it makes", () => {
    const f = DEFS.land_factory.build!, most = Math.max(...f.options.map((id) => DEFS[id]).filter((d) => !d.from).map((d) => (d.energy / d.work) * f.power));
    expect(DEFS.commander.makes!.energy + OUTSETS.economy.solar * DEFS.solar.makes!.energy).toBeGreaterThanOrEqual(most);
  });

  test("lets the script begin with a land factory", () => {
    const s = duel("economy"), ai = [0, 1].map((i) => new SkirmishAI(s, i, "normal"));
    for (let i = 0; i < 300; i++) { for (const a of ai) a.tick(); s.step(); }
    for (const p of [0, 1]) expect(ids(buildings(s, p))[7]).toBe("land_factory");
  });

  test("is told to a model, who is not to build it again", () => {
    const told = (o: OutsetName) => /Never leave builders idle or factories empty\. (.*?); factory makes/.exec(buildBrief(duel(o), 0, ""))![1];
    expect([told("bare"), told("economy")]).toEqual([
      "Opening that works: commander builds 3 mex near home, 2 solar, land_factory, more solar",
      "Both sides begin with 3 mex and 4 solar, finished, near their commander. Opening that follows from that: commander builds land_factory, then more solar",
    ]);
  });
});

describe("a big economy", () => {
  // 61 on a normal map and 17 on a large one have their sixth metal spot far away
  test.each([["normal", [1, 2, 7, 61, 84, 160]], ["large", [6, 17, 39, 42]]] as const)("stands finished on legal places, the same for both sides, and walls nobody in, on a %s map", (size, seeds) => {
    for (const seed of seeds) {
      const s = duel("big", seed, size), bare = duel("bare", seed, size), { world, cols } = s.map.size, cells = new Set<number>(), [mine, theirs] = [buildings(s, 0), buildings(s, 1)];
      expect([seed, ids(mine)]).toEqual([seed, [...Array(6).fill("mex"), "land_factory_2", ...Array(12).fill("solar")]]);
      expect([seed, ids(theirs), theirs.map((u) => [u.x, u.z])]).toEqual([seed, ids(mine), mine.map((u) => [world - u.x, world - u.z])]);
      for (const u of [...mine, ...theirs]) {
        expect([seed, u.id, bare.canPlace(u.def.id, u.x, u.z), u.progress, u.hp]).toEqual([seed, u.id, true, 1, u.def.hp]);
        for (const c of u.cells!) { expect([seed, u.id, cells.has(c)]).toEqual([seed, u.id, false]); cells.add(c); }
        const b = s.commander(u.owner)!; expect(Math.max(Math.abs(u.x - b.x), Math.abs(u.z - b.z)) - (u.def.size * 16) / 2).toBeGreaterThanOrEqual(40);
      }
      // from where the commander stands one walks to the other base, and to the edge of the factory
      const [a, b] = s.map.starts.map((p) => s.nav.cell(p.x, p.z)) as [number, number], seen = new Set([a]), next = [a];
      for (let c = next.pop(); c !== undefined; c = next.pop()) for (const d of [1, -1, cols, -cols]) if (!seen.has(c + d) && !s.nav.blocked(c + d)) { seen.add(c + d); next.push(c + d); }
      expect([seed, seen.has(b), mine[6]!.cells!.some((c) => [1, -1, cols, -cols].some((d) => seen.has(c + d)))]).toEqual([seed, true, true]);
    }
  });

  test("gives the energy that one level 2 land factory takes, whatever it makes", () => {
    const f = DEFS.land_factory_2.build!, most = Math.max(...f.options.map((id) => DEFS[id]).map((d) => (d.energy / d.work) * f.power));
    expect(DEFS.commander.makes!.energy + OUTSETS.big.solar * DEFS.solar.makes!.energy).toBeGreaterThanOrEqual(most);
  });

  test("is put to use by the script at once", () => {
    const s = duel("big"), ai = [0, 1].map((i) => new SkirmishAI(s, i, "normal")), works = (p: number) => buildings(s, p).find((u) => u.def.id === "land_factory_2")!;
    for (let i = 0; i < 20; i++) { for (const a of ai) a.tick(); s.step(); }
    for (const p of [0, 1]) expect(works(p).making?.def).toBe("engineer");
    for (let i = 0; i < 600; i++) { for (const a of ai) a.tick(); s.step(); }
    for (const p of [0, 1]) expect(s.units.filter((u) => u.owner === p && u.def.id === "engineer").length).toBeGreaterThan(1);
  });

  test("has advice for the general of the army too, who hears that both sides have the factory, and what it is for", () => {
    const war = (o: OutsetName) => adviceFor(briefParts(duel(o), 0).tips, "war");
    expect(war("big")).toContain("Both sides begin with a finished land_factory_2. It makes 2-3 engineers, then heavy_tank and tank, with a few raiders.");
    for (const o of ["bare", "economy"] as const) expect(war(o)).toContain("The first factory makes 2-3 engineers, then raiders and tanks.");
  });

  test("has energy for the opening that a model is told, and not without its solar arrays", () => {
    /** Seconds without energy in the first five minutes, when the Jarl builds a radar and what it is told to, and then helps the factory, and three engineers take two metal spots each. */
    const dry = (solar: number) => {
      const s = duel("big"), h = s.map.starts[0]!, jarl = s.commander(0)!, f = buildings(s, 0).find((u) => u.def.id === "land_factory_2")!, planned: { def: DefId; x: number; z: number }[] = [], sent = new Set<number>(); let ticks = 0;
      const give = (u: Unit, order: Order) => expect(s.issue(0, { c: "order", units: [u.id], order, queue: true })).toBeNull();
      const build = (u: Unit, def: DefId) => { const at = { def, ...s.findPlacement(def, h.x, h.z, Infinity, planned)! }; planned.push(at); give(u, { t: "build", ...at }); };
      build(jarl, "radar"); for (let i = 0; i < solar; i++) build(jarl, "solar"); give(jarl, { t: "repair", target: f.id });
      for (const [def, count] of [["engineer", 3], ["heavy_tank", 40]] as const) expect(s.issue(0, { c: "produce", factory: f.id, def, count })).toBeNull();
      for (let i = 0; i < 3000; i++) {
        s.step(); if (s.players[0]!.energy < 5) ticks++;
        for (const u of s.units) if (u.owner === 0 && u.def.id === "engineer" && !sent.has(u.id)) { sent.add(u.id); build(u, "mex"); build(u, "mex"); }
      }
      expect(sent.size).toBe(3); return ticks / 10;
    };
    const told = Number(/builds radar and (\d+) solar/.exec(buildBrief(duel("big"), 0, ""))?.[1] ?? 0);
    expect([dry(told), dry(0) > 120]).toEqual([0, true]);
  });

  test("has its factory in front of the commander, close by", () => {
    for (const seed of [7, 84, 160]) { // on these no metal spot is in the way
      const s = duel("big", seed), mid = s.map.size.world / 2, h = s.map.starts[0]!, f = buildings(s, 0).find((u) => u.def.id === "land_factory_2")!;
      expect([seed, Math.hypot(f.x - h.x - (mid - h.x) * 0.13, f.z - h.z - (mid - h.z) * 0.13) < 60]).toEqual([seed, true]);
    }
  });

  test("is told to a model, and to who reads the recording, which gives the same match again", () => {
    expect(buildBrief(duel("big"), 0, "")).toContain("Both sides begin with 6 mex, 12 solar and a land_factory_2, finished; some of the mex are far from home. Opening that follows from that: commander builds radar and 4 solar, then assists the land_factory_2, which takes more energy than you have without them; the first engineers build mex on more metal spots; factory makes 2-3 engineers, then heavy_tank and tank, with a few raiders.");
    expect(outsetCalled("big")).toBe("began with a big economy");
    const r = check(8, 3000, undefined, undefined, undefined, "big"); expect([r.faults, r.units > 40]).toEqual([[], true]);
  });
});

describe("a recording of a match that began with a small economy", () => {
  const { sim, rec } = play(7, 1500, true, undefined, undefined, "economy"), log = text(rec!), { lines, whole } = readLog(log);

  test("gives the same match again, and is true to it", () => {
    expect([whole, lines[0]]).toMatchObject([true, { e: "match", outset: "economy" }]);
    expect(stateOf(playAgain(lines)) === stateOf(sim)).toBe(true);
    const r = check(8, 3000, undefined, undefined, undefined, "economy"); expect([r.faults, r.units > 16]).toEqual([[], true]);
  });

  test("tells what was there from the start, and does not count it as built", () => {
    const s = tell({ lines, whole }), first = [...s.units.values()].filter((u) => u.first);
    expect([first.length, first.every((u) => lifeOf(s, u.id)[0]!.text.startsWith("Was there from the start"))]).toEqual([2 + 14, true]);
    s.tallies.forEach((t, i) => expect(t.sum.finished + t.sum.upgraded).toBe(sim.players[i]!.stats.built));
  });

  test("without a word of it, as in those from before there was a choice, began with only the commanders", () => {
    const bare = play(7, 300, true), old = begun(text(bare.rec!)); expect(old.includes("outset")).toBe(false);
    expect(stateOf(playAgain(readLog(old).lines)) === stateOf(bare.sim)).toBe(true);
  });

  test("can be read, but not played again, when this game does not have what it began with", () => {
    for (const outset of ["no such thing", "constructor", ""]) {
      const read = readLog(begun(log, outset)); expect([read.whole, tell(read).units.size]).toEqual([true, tell({ lines, whole }).units.size]);
      expect(() => playAgain(read.lines)).toThrow(`the sides began with “${outset}”, which this version of the game does not have`);
    }
    for (const outset of [7, null, ["economy"]]) expect(() => tell(readLog(begun(log, outset)))).toThrow("this is not the log of a match");
    expect([outsetCalled(), outsetCalled("bare"), outsetCalled("economy"), outsetCalled("constructor")]).toEqual(["", "", "began with a small economy", "began with a constructor"]);
  });
});
