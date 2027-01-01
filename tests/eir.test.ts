import { describe, expect, test } from "bun:test";
import { buildBrief } from "../src/llm/brief.ts";
import { LlmCommander } from "../src/llm/commander.ts";
import { NOT_YOURS, ROLES, type RoleId } from "../src/llm/role.ts";
import type { LlmReply } from "../src/llm/schema.ts";
import { Routes } from "../src/render/routes.ts";
import { CELL, DEFS, STRUCTURES, starts, type DefId } from "../src/sim/defs.ts";
import { Sim, type Order, type Unit } from "../src/sim/sim.ts";
import { side as led } from "./sides.ts";
import { camp } from "./staff.ts";

const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const EIR = DEFS.eir, REACH = EIR.build!.range, SPAN = 900;
/** Hit points for each tick that one at this power gives another. */
const rate = (id: DefId, power = EIR.build!.power) => (DEFS[id].hp / DEFS[id].work) * power * 0.07;
/** Open land across the middle of the map, from west to east, with nobody on it. Both sides have money. */
function field() {
  const s = new Sim(7, [{ name: "A" }, { name: "B" }]), x = 570, z = 1024;
  for (let i = -160; i <= SPAN + 160; i += CELL) for (let j = -400; j <= 400; j += CELL) s.map.blocked[s.nav.cell(x + i, z + j)] = 0;
  s.nav.version++;
  const put = (id: DefId, owner: number, dx: number, dz = 0, share = 1) => { const u = s.spawn(id, owner, x + dx, z + dz, 1); u.hp = u.def.hp * share; return u; };
  const order = (us: Unit[], o: Order, queue = false) => s.issue(0, { c: "order", units: us.map((u) => u.id), order: o, queue });
  const run = (ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { for (const p of s.players) Object.assign(p, { metal: 900, energy: 900 }); s.step(); s.fx.length = 0; each?.(); } };
  const until = (f: () => boolean, max = 3000) => { let i = 0; while (!f() && i++ < max) run(1); return f(); };
  /** One that stands where it is, does no harm, and falls only when it is told to. */
  const post = (id: DefId, dx: number, dz = 0) => { const u = put(id, 1, dx, dz); u.hp = 1e9; u.reload = 1e9; return u; };
  return { s, x, z, put, order, run, until, post };
}

describe("an Eir mends", () => {
  test("whoever is hurt within her reach by herself, a giant before all else, and of those the one that is worst off", () => {
    const t = field(), e = t.put("eir", 0, 0), tank = t.put("tank", 0, 40, 0, 0.1), heavy = t.put("heavy_tank", 0, 0, 50, 0.3), jotun = t.put("jotun", 0, -60, 0, 0.9), fenrir = t.put("fenrir", 0, 0, -60, 0.8), tower = t.put("bastion", 0, 60, 60, 0.5), done: string[] = [], all = [tank, heavy, jotun, fenrir, tower];
    expect(t.until(() => { for (const u of all) if (u.hp >= u.def.hp && !done.includes(u.def.id)) done.push(u.def.id); return done.length === all.length; }, 900)).toBe(true);
    expect([done.slice(0, 2), e.orders]).toEqual([["fenrir", "jotun"], []]);
  });

  test("as fast as the table says, and nobody out of her reach, of the other side, or herself", () => {
    const t = field(), e = t.put("eir", 0, 0, 0, 0.5), near = t.put("jotun", 0, REACH, 0, 0.5), off = t.put("jotun", 0, -REACH - 40, 0, 0.5), foe = t.post("tank", 0, 60); foe.hp = 1; for (const u of [near, off]) u.reload = 1e9;
    t.run(10); const { hp } = near; t.run(20);
    expect((near.hp - hp) / 20).toBeCloseTo(rate("jotun"), 3);
    expect([e.hp, off.hp, foe.hp]).toEqual([EIR.hp / 2, off.def.hp / 2, 1]);
    near.dead = true; t.run(20); expect([e.job, foe.hp]).toEqual([null, 1]); // also with nobody else there
  });

  test("another Eir, who mends her too", () => {
    const t = field(), [a, b] = [t.put("eir", 0, 0, 0, 0.5), t.put("eir", 0, 60, 0, 0.5)];
    expect(t.until(() => a.hp >= EIR.hp - 1 && b.hp >= EIR.hp - 1, 900)).toBe(true);
  });

  test("while she walks, by herself or along with others, and gets there no later for it", () => {
    for (const how of ["move", "patrol", "attackMove"] as const) {
      const t = field(), there = (dz: number) => { const e = t.put("eir", 0, 0, dz), all = how === "move" ? [e] : [e, t.put("heavy_tank", 0, 60, dz)]; t.order(all, { t: how, x: t.x + 420, z: t.z + dz }); return e; };
      const e = there(0), free = there(300), hurt = [60, 200, 340].map((dx) => t.put("jotun", 0, dx, 90, 0.5)), at = (u: Unit) => t.until(() => u.x > t.x + 330, 400) && t.s.tick;
      const first = Number(at(e)), last = Number(at(free));
      expect([how, first > 0, hurt.every((u) => u.hp > u.def.hp / 2 + rate("jotun") * 10), last - first < 5]).toEqual([how, true, true, true]);
    }
  });

  test("on patrol alone she stops for it as other builders do, for a giant first, and then for a wreck. With an army she does not stop", async () => {
    for (const dz of [70, -70]) {
      const t = field(), e = t.put("eir", 0, 0), j = t.put("jotun", 0, 40, dz, 0.9), tank = t.put("tank", 0, 40, -dz, 0.2), id = t.s["nextId"]++, done: string[] = [], where: number[] = [], over = { jotun: () => j.hp >= j.def.hp - 1, tank: () => tank.hp >= tank.def.hp - 1, wreck: () => !t.s.wrecks.has(id) };
      t.s.wrecks.set(id, { id, def: DEFS.tank, x: t.x + 40, z: t.z + 20, heading: 0, metal: 600, full: 600 }); t.order([e], { t: "patrol", x: t.x + 600, z: t.z });
      for (let i = 0; i < 1500 && done.length < 3; i++) { for (const p of t.s.players) Object.assign(p, { metal: 300, energy: 900 }); t.s.step(); for (const [n, f] of Object.entries(over)) if (f() && !done.includes(n)) { done.push(n); where.push(e.x); } }
      expect([dz, done, Math.max(...where) - Math.min(...where) < 60, t.until(() => e.x > t.x + 580), e.orders.length]).toEqual([dz, ["jotun", "tank", "wreck"], true, true, 2]);
    }
    const u = field(), f = u.put("eir", 0, 0), big = u.put("jotun", 0, 60); const low = u.put("tank", 0, 200, 90); u.order([f, big], { t: "patrol", x: u.x + 600, z: u.z });
    const metal = () => u.s.wrecks.get(99_999)?.metal; u.s.wrecks.set(99_999, { id: 99_999, def: DEFS.tank, x: u.x + 430, z: u.z + 20, heading: 0, metal: 600, full: 600 });
    expect([u.until(() => { low.hp = 1; u.s.players[0]!.capM = 2000; return big.x > u.x + 560; }, 900), d2(f, big) < 110, metal()]).toEqual([true, true, 600]); // one that is never whole keeps her from nothing, and a wreck she leaves
    expect((await Bun.file(new URL("../README.md", import.meta.url)).text())).toContain("as all builders do, but an Eir that patrols with an army only repairs");
  });

  test("on patrol alone she stops also for what is being shot at, where another builder walks on", () => {
    const left = (id: DefId) => { const t = field(), b = t.put(id, 0, 0), forge = t.put("forge", 0, 200, 90, 0.3); t.order([b], { t: "patrol", x: t.x + 600, z: t.z }); expect(t.until(() => { forge.lastHit = t.s.tick; return b.x > t.x + 500; })).toBe(true); return Math.round((forge.hp / forge.def.hp) * 10) / 10; };
    expect((["engineer", "engineer_2", "eir"] as const).map(left)).toEqual([0.3, 0.3, 1]);
  });

  test("under fire, so that a giant lives through what kills one without her", () => {
    const left = (who: DefId | null) => { const t = field(), j = t.put("jotun", 0, 0, 0, 0.6); if (who) t.put(who, 0, -70); const guns = [-60, 0, 60].map((dz) => t.put("bastion", 1, 250, dz)); for (const g of guns) g.hp = 1e9; t.run(700); return j.dead ? 0 : j.hp; };
    expect([left(null), left("eir") > DEFS.jotun.hp * 0.3]).toEqual([0, true]);
  });

  test("before she helps to build, and then she helps as any builder does", () => {
    const t = field(), e = t.put("eir", 0, 0), j = t.put("jotun", 0, 60, 0, 0.9), site = t.s["raise"]("laser_tower", 0, t.x - 60, t.z, 0.1);
    t.run(12); expect([e.job, site.progress]).toEqual([{ kind: "repair", id: j.id }, 0.1]);
    expect(t.until(() => site.progress >= 1, 400)).toBe(true); expect(j.hp).toBeGreaterThan(j.def.hp - 2);
  });

  test("but what she is told to build, repair or reclaim comes first", () => {
    const t = field(), e = t.put("eir", 0, 0), j = t.put("jotun", 0, 60, 0, 0.5), tank = t.put("tank", 0, 0, 60, 0.1);
    t.order([e], { t: "repair", target: tank.id }); t.run(3); expect(e.job).toEqual({ kind: "repair", id: tank.id });
    t.order([e], { t: "build", def: "bastion", x: t.x - 90, z: t.z }); t.run(20); expect(e.job?.kind).toBe("site");
    expect(t.until(() => !e.orders.length, 400)).toBe(true); t.run(6); expect(e.job).toEqual({ kind: "repair", id: j.id });
  });
});

describe("an Eir goes along with an army", () => {
  test("behind the giants in it, also when others shoot further or are nearer to her", () => {
    for (const giant of ["jotun", "fenrir"] as const) {
      const t = field(), foe = t.post("bastion", 700), big = t.put(giant, 0, 0), rest = (["sniper", "tank", "tank", "heavy_tank"] as const).map((id, i) => t.put(id, 0, 0, 40 * (i + 1))), e = t.put("eir", 0, 0, 90);
      expect(t.order([e, ...rest, big], { t: "attackMove", x: t.x + SPAN, z: t.z })).toBeNull();
      t.run(600); expect([giant, d2(e, big) < 110, d2(e, foe) > d2(big, foe) + 30, e.orders.length]).toEqual([giant, true, true, 1]);
    }
  });

  test("behind the others when there is no giant, and no longer than one of them has the order", () => {
    const t = field(), tanks = [0, 1, 2].map((i) => t.put("heavy_tank", 0, 0, 30 * i)), e = t.put("eir", 0, -40); let most = -Infinity;
    t.order([e, ...tanks], { t: "attackMove", x: t.x + SPAN, z: t.z }); t.run(100, () => { most = Math.max(most, e.x - Math.max(...tanks.map((u) => u.x))); });
    expect([e.x > t.x + 60, most < 0]).toEqual([true, true]);
    for (const u of tanks) t.s["hurt"](u, 1e9, 1);
    t.run(3); expect(e.orders).toEqual([]);
  });

  test("but never attacks alone", () => {
    const t = field(), e = t.put("eir", 0, 0), foe = t.post("tank", 200);
    t.run(10); expect([t.order([e], { t: "attack", target: foe.id }), t.order([e], { t: "attackMove", x: t.x + 400, z: t.z }), e.orders]).toEqual(["those units cannot attack", "those units cannot attack", []]);
  });

  test("after a giant that she is told to repair or to guard, also when it is whole, and the line on the map says so", () => {
    for (const how of ["repair", "guard"] as const) for (const id of ["jotun", "fenrir", "tank"] as const) {
      const t = field(), e = t.put("eir", 0, 0), v = t.put(id, 0, 80), sindre = t.put("engineer_2", 0, 0, 200), routes = new Routes(t.s);
      t.order([e, sindre], { t: how, target: v.id }); routes.budget = 1e9; const shown = routes.plan(0, [e], [], true).stops.map((p) => p.t); t.order([v], { t: "move", x: t.x + 700, z: t.z }); let far = 0;
      t.run(400, () => { if (t.s.tick > 250) far = Math.max(far, d2(e, v)); });
      expect([how, id, shown, far < 200, e.orders.length, sindre.orders.length]).toEqual([how, id, [how], true, 1, how === "guard" ? 1 : 0]); // a Sindre is done with a whole one
    }
  });
});

describe("an Eir who is told to repair one and then something else", () => {
  test("goes on when it is whole, and the line on the map shows both", () => {
    for (const [share, shows] of [[0.5, ["repair", "build"]], [1, ["build"]]] as const) for (const id of ["tank", "jotun"] as const) {
      const t = field(), e = t.put("eir", 0, 0), v = t.put(id, 0, 220, 0, share), routes = new Routes(t.s); let near = Infinity; routes.budget = 1e9;
      t.order([e], { t: "repair", target: v.id }); t.order([e], { t: "build", def: "laser_tower", x: t.x - 150, z: t.z }, true);
      const see = (all: boolean) => routes.plan(0, [e], [], all).stops.map((p): string => p.t), shown = [see(true), see(false)]; t.until(() => { near = Math.min(near, d2(e, v)); return !e.orders.length; }, 1200);
      expect([id, share, shown, e.orders, t.s.units.filter((u) => u.def.id === "laser_tower" && u.progress >= 1).length, v.hp >= v.def.hp - 1, near < 200]).toEqual([id, share, [[...shows], share < 1 ? ["repair"] : []], [], 1, true, share < 1]);
    }
  });
  test("and stays with it again once that is all she has to do", () => {
    const t = field(), e = t.put("eir", 0, 0), v = t.put("tank", 0, 80, 0, 0.5); t.order([e], { t: "repair", target: v.id }); t.run(200); expect([v.hp >= v.def.hp - 1, e.orders.length]).toEqual([true, 1]);
    t.order([e], { t: "move", x: t.x + 300, z: t.z }, true); t.run(3); expect(e.orders.map((o) => o.t)).toEqual(["move"]);
  });
});

test("the line on the map shows a repair of a whole one only where an Eir stays with it", () => {
  const t = field(), e = t.put("eir", 0, 0), v = t.put("tank", 0, 0, 260), routes = new Routes(t.s), at = (dx: number) => ({ x: t.x + dx, z: t.z }), repair: Order = { t: "repair", target: v.id }; routes.budget = 1e9;
  const shows = (next: Order | null, ...orders: Order[]) => { e.orders = []; orders.forEach((o, i) => t.order([e], o, i > 0)); return routes.plan(0, [e], next ? [next] : [], true).stops.map((p): string => p.t); };
  expect([shows(null, repair), shows(null, { t: "move", ...at(200) }, repair), shows({ t: "move", ...at(200) }, repair)]).toEqual([["repair"], ["move", "repair"], ["move"]]);
  // a patrol never ends, so nothing after it is the last thing she does
  const patrol: Order = { t: "patrol", ...at(200) }, move: Order = { t: "move", ...at(-60) }; for (const list of [[patrol, repair], [move, patrol, repair], [patrol, move, repair]]) expect(shows(null, ...list)).not.toContain("repair"); let near = Infinity, stays = 0;
  e.orders = []; t.order([e], patrol); t.order([e], repair, true); t.run(900, () => { near = Math.min(near, d2(e, v)); if (e.orders[0]!.t === "repair") stays++; }); expect([stays < 3, near > 200, e.orders.map((o) => o.t)]).toEqual([true, true, ["patrol", "patrol"]]);
});

test("an Eir starts all that a Sindre can, and builds it four times as fast", () => {
  const took = (who: DefId, def: DefId) => { const t = field(), b = t.put(who, 0, 0); expect(t.order([b], { t: "build", def, x: t.x + 90, z: t.z })).toBeNull(); expect(t.until(() => t.s.units.some((u) => u.def.id === def), 50)).toBe(true); const from = t.s.tick; expect(t.until(() => !b.orders.length, 4000)).toBe(true); return t.s.tick - from; };
  expect(EIR.build!.options).toEqual([...DEFS.engineer_2.build!.options, "muspel"]);
  for (const def of ["bastion", "fusion", "forge"] as const) expect([def, Math.abs(took("engineer_2", def) / took("eir", def) - 4) < 0.3]).toEqual([def, true]);
});

test("the list of controls and the README name everyone who can start what not every builder can", async () => {
  const read = (f: string) => Bun.file(new URL(`../${f}`, import.meta.url)).text(), line = /<dt>B, then a letter<\/dt><dd>(.*?)<\/dd>/.exec(await read("index.html"))![1]!, named = line.split(". ").flatMap((s) => (/ takes? /.test(s) ? s.split(/ takes? /)[0]! : [])).join().toLowerCase(), who = (id: DefId) => (Object.keys(DEFS) as DefId[]).filter((w) => starts(DEFS[w], id));
  for (const id of STRUCTURES) if (!starts(DEFS.engineer, id)) for (const w of who(id)) expect([id, w, line.includes(DEFS[w].name), named.includes(DEFS[id].name.toLowerCase())]).toEqual([id, w, true, true]);
  expect([who("forge"), who("muspel")]).toEqual([["engineer_2", "eir"], ["eir"]]); expect(line).toEndWith(". A Muspel takes an Eir"); expect(line).toMatch(/^build a structure\. The bastion, the fusion plant and the Forge take a Sindre, from a level 2 land factory, or an Eir, from a Forge\. A High Jarl can start the first two/); // and not the third
  const how = /Only a[^.]* can start a Forge,[^.]*\./.exec(await read("README.md"))![0]; expect(how).toBe("Only a Sindre or an Eir, a giant from the Forge, can start a Forge, and only those two or an upgraded Jarl a bastion or a fusion plant.");
});

describe("a model with an Eir", () => {
  const side = () => {
    const t = field(), c = new LlmCommander(t.s, 0), e = t.put("eir", 0, 0), j = t.put("jotun", 0, 80), b = t.put("engineer", 0, 0, 120);
    const say = (...orders: LlmReply["orders"]) => { const r = c.report(); c.execute({ plan: "", orders }); return { r, failed: [...c.failed] }; };
    return { ...t, c, e, j, b, say };
  };
  test("has her in a squad with the giants, and not among the builders or the idle", () => {
    const { say, e, j, b } = side(), { r } = say();
    expect(r).toMatch(/- reserve: (1 jotun, 1 eir|1 eir, 1 jotun) /); expect(r).toContain(`#${e.id} eir `); expect(r).toContain("ready to mend");
    say({ do: "attack", who: "army", where: "M8" }); expect([e, j, b].map((u): string => u.orders[0]?.t ?? "none")).toEqual(["attackMove", "attackMove", "none"]);
    for (const who of ["builders", "idle"]) { b.orders = []; e.orders = []; say({ do: "move", who, where: "C8" }); expect([who, e.orders, b.orders[0]?.t]).toEqual([who, [], "move"]); }
  });
  test("has her build when it names her, by number or by type", () => {
    for (const by of ["id", "type"]) { const { say, e } = side(); expect([by, say({ do: "build", who: by === "id" ? `#${e.id}` : "eir", what: "bastion", where: "home" }).failed, e.orders[0]?.t]).toEqual([by, [], "build"]); }
  });
  test("is the general who leads the giants", () => {
    const { e, j } = side(); for (const u of [e, j]) expect([u.def.id, ROLES.filter((r) => r.owns(u)).map((r) => r.id)]).toEqual([u.def.id, ["war"]]);
  });
  test("reads what the giants of a squad do, not what she builds, and of her under the builders", () => {
    for (const first of ["eir", "jotun"] as const) {
      const t = field(), c = new LlmCommander(t.s, 0), us = (first === "eir" ? ["eir", "jotun"] as const : ["jotun", "eir"] as const).map((id, i) => t.put(id, 0, 80 * i)), e = us.find((u) => u.def.mends)!, j = us.find((u) => !u.def.mends)!, squad = () => c.report().split("\n").find((l) => l.startsWith("- reserve: "))!;
      t.order([e], { t: "build", def: "bastion", x: t.x - 90, z: t.z }); expect([first, squad()]).toEqual([first, expect.stringMatching(/, idle$/)]); expect(c.report()).toMatch(new RegExp(`#${e.id} eir \\w+ building bastion`));
      t.order([j], { t: "attackMove", x: t.x + 500, z: t.z }); expect([first, squad()]).toEqual([first, expect.stringContaining("attacking towards")]);
      j.dead = true; t.s.units = t.s.units.filter((u) => u !== j); expect([first, squad()]).toEqual([first, expect.stringContaining("building bastion")]); // with nobody else there, it is about her
    }
  });
  test("is not told that he has one, when another general leads her", () => {
    const of = (role: (typeof ROLES)[number], who: DefId[], making = false, first = false) => {
      const t = field(), c = new LlmCommander(t.s, 0, role.id, { bar: (u) => (role.owns(u) ? null : NOT_YOURS), leads: (u) => role.owns(u), fights: role.id !== "economy", builds: role.id === "economy", more: () => [], jarl: "JARL" }), us = who.map((id, i) => t.put(id, 0, 90 * i));
      if (making) us.find((u) => u.def.id === "forge")!.queue = [{ def: "eir", n: 1 }];
      c.report(); c.execute({ plan: "", orders: [{ do: "build", who: first ? `#${us[0]!.id}` : "builders", what: "forge", where: "home" }] }); return c.failed.map((f) => f.split(": ").slice(1).join(": ").replaceAll(/#\d+/g, (id) => us.find((u) => `#${u.id}` === id)!.def.id))[0];
    };
    const [njord, , tyr] = ROLES as [(typeof ROLES)[number], unknown, (typeof ROLES)[number]], makes = "only an engineer_2 or an eir can start a forge: a land_factory_2 makes one. ";
    expect(of(njord, ["engineer", "eir"])).toStartWith(`${makes}eir could start it too (${NOT_YOURS}). `);
    expect(of(njord, ["engineer", "forge"], true)).toStartWith(`${makes}Any builder`);
    expect(of(njord, ["engineer", "engineer_2", "eir"])).toBeUndefined();
    expect(of(njord, ["engineer", "engineer_2", "eir"], false, true)).toStartWith("only an engineer_2 or an eir can start a forge: you have engineer_2. Any builder");
    expect(of(tyr, ["tank", "eir"])).toContain("only an engineer_2 or an eir can start a forge: you have eir. ");
    expect([njord, tyr].map((r) => r.duty(false, ROLES).includes("An eir goes with the army, so it is not yours"))).toEqual([true, false]);
  });
  test("is told of one on order only if he will lead it", async () => {
    const top = async (roles: RoleId[], what: DefId) => {
      const c = led({ roles }), { sim, models, on } = c, b = sim.commander(0)!, forge = sim.spawn(what === "eir" ? "forge" : "land_factory_2", 0, b.x + 120, b.z + 120, 1), e = sim.spawn("engineer", 0, b.x - 60, b.z, 1); forge.queue = [{ def: what, n: 1 }];
      models.top.next = [{ plan: "", orders: [{ do: "build", who: `#${e.id}`, what: "forge", where: "home" }] }]; await on(130); return /only an engineer_2 or an eir can start a forge: (.*?)\. Any builder/.exec(models.top.reports.at(-1)!.text)?.[1]?.replaceAll(/#\d+/g, "#");
    };
    expect([await top(["war"], "eir"), await top(["war", "scouting"], "eir"), await top(["war"], "engineer_2"), await top(["scouting"], "eir")]).toEqual(["a land_factory_2 makes one", "a land_factory_2 makes one", "one is on order in #", "one is on order in #"]);
    const t = field(), c = new LlmCommander(t.s, 0), e = t.put("engineer", 0, 0), f = t.put("forge", 0, 200); f.queue = [{ def: "eir", n: 1 }]; c.report(); c.execute({ plan: "", orders: [{ do: "build", who: `#${e.id}`, what: "fusion", where: "home" }] });
    expect(c.failed[0]).toContain(`one is on order in #${f.id}. Any builder`); // with a whole side to lead
  });
  test("is asked again when a factory of his has nothing to make, and not because she builds nothing", async () => {
    const asked = async (id: DefId) => { const { sim, models, on, quiet } = camp(["war"]), b = sim.commander(0)!; for (const dz of [40, 80]) sim.spawn("tank", 0, b.x - 90, b.z + dz, 1); await quiet(); const at = id === "land_factory" ? sim.findPlacement(id, b.x + 90, b.z)! : { x: b.x - 90, z: b.z }; sim.spawn(id, 0, at.x, at.z, 1); await on(60); return models.war.reports.length; }; // without a reason the next report comes after 120 ticks. One more in an army of three is none
    expect([await asked("land_factory"), await asked("heavy_tank"), await asked("eir")]).toEqual([1, 0, 0]);
  });
  test("is told what she does, and that she is no help without giants", () => {
    const brief = buildBrief(new Sim(7, [{ name: "A" }, { name: "B" }]), 0, "");
    expect(brief).toContain(`- eir: ${EIR.role}.`); expect(brief).toContain("walks behind them when they attack and mends all near it by itself, the giants first, also under fire. In a few test matches"); expect(EIR.role).toContain("mends all near it, giants first. Follows an army that attacks."); expect(brief).toContain("Without giants it loses"); expect(brief).toContain("name it to have it build");
  });
});
