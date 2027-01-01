import { describe, expect, test } from "bun:test";
import { fight, uneven } from "../scripts/fights.ts";
import { builderMenu } from "../src/input/controls.ts";
import { buildBrief } from "../src/llm/brief.ts";
import { CELL, DEFS, STRUCTURES, worth, type DefId } from "../src/sim/defs.ts";
import { Sim, type Unit } from "../src/sim/sim.ts";

const MUSPEL = DEFS.muspel, GUN = MUSPEL.weapon!;
/** Open land with a Muspel on it that is loaded, and nobody else. */
function field() {
  const s = new Sim(7, [{ name: "A" }, { name: "B" }]), x = 1024, z = 1024;
  for (let i = -500; i <= 500; i += CELL) for (let j = -500; j <= 500; j += CELL) s.map.blocked[s.nav.cell(x + i, z + j)] = 0;
  s.nav.version++;
  const put = (id: DefId, owner: number, dx: number, dz = 0) => s.spawn(id, owner, x + dx, z + dz, 1), gun = put("muspel", 0, 0);
  /** One that stands where it is, and does no harm. */
  const post = (id: DefId, dx: number, dz = 0) => { const u = put(id, 1, dx, dz); u.reload = 1e9; return u; };
  const run = (ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { s.step(); s.fx.length = 0; each?.(); } };
  const lost = (u: Unit) => Math.round(u.def.hp - u.hp);
  return { s, x, z, put, post, run, lost, gun };
}
/** Until the first shell has come down. */
const shot = (t: ReturnType<typeof field>) => { let was = 0; for (let i = 0; i < 100; i++) { t.run(1); if (was && !t.s.projectiles.length) return; was = t.s.projectiles.length; } throw new Error("it did not shoot"); };

describe("a Muspel", () => {
  test("is started by an Eir and nobody else, with a key of its own beside those that every builder has", () => {
    expect((Object.keys(DEFS) as DefId[]).filter((id) => DEFS[id].build?.options.includes("muspel"))).toEqual(["eir"]);
    const keys = builderMenu(DEFS.eir).map((c) => c.key); expect([keys.length, new Set(keys).size, keys.at(-1), keys.every(Boolean)]).toEqual([13, 13, "t", true]);
    for (const id of ["engineer", "engineer_2", "commander_2"] as const) for (const c of builderMenu(DEFS[id])) expect([id, c.def, c.key]).toEqual([id, c.def, keys[STRUCTURES.indexOf(c.def)]!]); // nothing moved for the others
    const t = field(), e = t.put("eir", 0, 120), b = t.put("engineer_2", 0, -120), order = (u: Unit) => t.s.issue(0, { c: "order", units: [u.id], order: { t: "build", def: "muspel", x: t.x, z: t.z + 160 } });
    expect([order(b), b.orders.length, order(e), e.orders.length]).toEqual([expect.any(String), 0, null, 1]);
  });

  test("clears a wide circle with one shot, and spares what is outside of it and its own side", () => {
    const t = field(), hit = t.post("jotun", 180), near = [[60, 0], [20, 60], [20, -60]].map(([dx, dz]) => t.post("tank", 180 + dx!, dz!)), out = t.post("tank", 180, 110), own = t.put("tank", 0, 200, -40); own.reload = 1e9;
    shot(t); // at the nearest
    expect([t.lost(hit), near.map((u) => u.dead), out.hp, own.hp]).toEqual([GUN.toUnits!, [true, true, true], out.def.hp, own.def.hp]);
  });

  test("does a third as much to a building, and takes what is armed before one that is not", () => {
    const t = field(), forge = t.post("forge", 260); shot(t); expect(t.lost(forge)).toBe(GUN.damage); expect(GUN.toUnits! / GUN.damage).toBe(3);
    const u = field(), house = u.post("forge", 180, 120), foe = u.post("jotun", 220, -150); shot(u); expect([u.lost(house), u.lost(foe)]).toEqual([0, GUN.toUnits!]);
  });

  test("reaches as far as a Bastion and less far than a Mjolnir, which hits it from out of its reach when somebody shows it the way", () => {
    expect([GUN.range, GUN.range < DEFS.artillery.weapon!.range, GUN.range < MUSPEL.vision]).toEqual([DEFS.bastion.weapon!.range, true, true]); expect(MUSPEL.role).toContain("Outranged by artillery");
    const t = field(), arty = t.put("artillery", 1, GUN.range + 30), eye = t.post("mobile_radar", GUN.range + 90); expect(eye.def.radar).toBeGreaterThan(GUN.range);
    t.run(400); expect([t.lost(t.gun) > 0, arty.hp]).toEqual([true, arty.def.hp]);
  });

  test("loses to a group of Mjolnirs with a Vor for its own price, though those behind push the first ones nearer", () => {
    for (const seed of [5, 6, 7]) for (const flip of [false, true]) {
      const s = new Sim(seed, [{ name: "A" }, { name: "B" }]), armies = ["muspel", "artillery*29+mobile_radar*1"]; fight(s, flip ? armies.reverse() : armies, 3600);
      const left = (id: DefId) => s.units.filter((u) => !u.dead && u.def.id === id).length; expect([seed, flip, left("muspel"), left("artillery")]).toEqual([seed, flip, 0, 15]);
    }
  });

  test("loses to one Jotun, which costs more, and not to a Fenrir or a crowd for its own price, and three beat two Jotuns", () => {
    const meets = (id: DefId, n: number, guns = 1) => { const t = field(), all = [t.gun, ...[-100, 100].slice(0, guns - 1).map((dz) => t.put("muspel", 0, 0, dz))], us = Array.from({ length: n }, (_, i) => t.put(id, 1, 380 + 24 * Math.floor(i / 8), ((i % 8) - Math.min(7, n - 1) / 2) * 26)); t.s.issue(1, { c: "order", units: us.map((u) => u.id), order: { t: "attackMove", x: t.x, z: t.z } }); t.run(1500); return all.every((u) => u.dead) ? "lost" : us.every((u) => u.dead) ? "won" : "neither"; };
    expect([worth(DEFS.jotun) > worth(MUSPEL), meets("jotun", 1), meets("fenrir", 1), meets("tank", 16), meets("heavy_tank", 5), meets("raider", 36), meets("jotun", 2, 3)]).toEqual([true, "lost", "won", "won", "won", "won", "won"]);
    expect([meets("fenrir", 2), meets("fenrir", 3, 2)]).toEqual(["lost", "won"]); // as tough as its price says: with 9,000 hit points two lose to three Fenrirs, and with 20,000 one beats two
  });

  test("can be fought at a fair price: three of them cost about as much as two Jotuns", () => { expect(uneven("muspel:jotun", [10500])).toBe(""); });

  test("is as the README says", async () => {
    const readme = await Bun.file(new URL("../README.md", import.meta.url)).text(), text = readme.split("### The Muspel")[1]!.split("\n## ")[0]!, n = (x: number) => x.toLocaleString("en"), secs = MUSPEL.work / DEFS.eir.build!.power;
    for (const says of [`costs ${n(MUSPEL.metal)} metal and ${n(MUSPEL.energy)} energy, and takes her ${secs} seconds if you have ${MUSPEL.metal / secs} metal and ${MUSPEL.energy / secs} energy a second`, `One shot every five seconds does ${n(GUN.toUnits!)} damage to the unit it hits, and less to those around it, down to half of that ${GUN.splash} away.`, `It reaches ${GUN.range}, as far as a bastion`, "To a building it does a third as much."]) expect(text).toContain(says);
    expect([GUN.reload, GUN.toUnits! / GUN.damage]).toEqual([5, 3]);
    // one that stands so far beside the one it hits, counted from its body
    const beside = (gap: number) => { const t = field(), hit = t.post("jotun", 200), by = t.post("jotun", 200, gap + DEFS.jotun.radius); shot(t); return [t.lost(hit), t.lost(by)]; }, [near, far, out] = [GUN.splash / 2, GUN.splash - 2, GUN.splash + 2].map(beside);
    expect([near![0], far![0], out![1]]).toEqual([GUN.toUnits!, GUN.toUnits!, 0]); expect(near![1]! / GUN.toUnits!).toBeCloseTo(0.75, 1); expect(far![1]! / GUN.toUnits!).toBeCloseTo(0.5, 1);
  });

  test("is known to a model: who starts it, what it does to units, what it beats and what beats it", () => {
    const brief = buildBrief(new Sim(7, [{ name: "A" }, { name: "B" }]), 0, "");
    for (const says of [`- muspel: ${MUSPEL.role}.`, "dps 200 vs ground, but 600 vs units and commanders", "but only 38 vs units and commanders", "Only an eir can start: muspel.", "For the same metal, muspel beats any army on the ground, the giants too, but one jotun beats one muspel. It loses to bomber and heavy_bomber, and to tank and artillery with a mobile_radar: keep aa_tower and a gungnir beside it."]) expect(brief).toContain(says);
  });
});
