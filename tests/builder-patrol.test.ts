import { describe, expect, test } from "bun:test";
import { CELL, DEFS, TICK, type DefId } from "../src/sim/defs.ts";
import { Sim, type Order, type Unit } from "../src/sim/sim.ts";

const LEG = 600, BUILDERS = ["engineer", "engineer_2", "armed_engineer", "commander"] as const;
/** Open land with nobody on it, and room for metal. */
function field() {
  const s = new Sim(7, [{ name: "A" }, { name: "B" }]), x = 570, z = 1024, p = s.players[0]!;
  for (let i = -160; i <= LEG + 160; i += CELL) for (let j = -300; j <= 300; j += CELL) s.map.blocked[s.nav.cell(x + i, z + j)] = 0;
  s.nav.version++;
  const put = (id: DefId, dx: number, dz = 0, owner = 0, progress = 1) => s.spawn(id, owner, x + dx, z + dz, progress);
  const wreck = (dx: number, dz = 0, metal = 60) => { const id = s["nextId"]++; s.wrecks.set(id, { id, def: DEFS.tank, x: x + dx, z: z + dz, heading: 0, metal, full: metal }); return id; };
  const order = (u: Unit, t: "patrol" | "move" | "attackMove", dx = LEG, queue = false) => s.issue(0, { c: "order", units: [u.id], order: { t, x: x + dx, z } as Order, queue });
  let metal: number | null = 300; // null: as the match has it
  const run = (ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { if (metal !== null) p.metal = metal; p.energy = 900; s.step(); s.fx.length = 0; each?.(); } };
  const until = (f: () => boolean, max = 1500) => { let i = 0; while (!f() && i++ < max) run(1); return f(); };
  return { s, p, x, z, put, wreck, order, run, until, hoard: (m: number | null) => { metal = m; } };
}
const hurt = (u: Unit) => { u.hp = u.def.hp * 0.5; return u; }, whole = (u: Unit) => u.hp >= u.def.hp - 1;

describe("a builder on patrol", () => {
  test("repairs what is damaged beside its way, and goes on with its round", () => {
    for (const id of BUILDERS) {
      const t = field(), b = t.put(id, 0), tank = hurt(t.put("tank", 250, 50)), solar = hurt(t.put("solar", 400, -60));
      expect(t.order(b, "patrol")).toBeNull();
      expect([id, t.until(() => whole(tank) && whole(solar))]).toEqual([id, true]);
      expect([id, t.until(() => b.x > t.x + LEG - 20), t.until(() => b.x < t.x + 20)]).toEqual([id, true, true]);
      expect(b.orders.map((o) => o.t)).toEqual(["patrol", "patrol"]);
    }
  });

  test("turns the wrecks beside its way into metal, also those that come later", () => {
    for (const id of BUILDERS) {
      const t = field(), b = t.put(id, 0), two = [t.wreck(200, 50), t.wreck(420, -50)], left = () => two.filter((w) => t.s.wrecks.has(w)).length;
      t.order(b, "patrol"); let got = 0;
      expect([id, (t.run(600, () => { got += t.p.wreckM * TICK; }), left()), Math.round(got)]).toEqual([id, 0, 120]);
      two.push(t.wreck(300)); expect([id, t.until(() => !left()), t.until(() => b.x < t.x + 20), t.until(() => b.x > t.x + LEG - 20)]).toEqual([id, true, true, true]);
    }
  });

  test("stands while it works: it helps with what is being built, repairs, and then reclaims", () => {
    const t = field(), b = t.put("engineer", 0), site = t.put("solar", 40, 50, 0, 0.2), w = t.wreck(20, 30), tank = hurt(t.put("tank", 40, -40));
    t.order(b, "patrol");
    // it looks for the next thing to repair twice a second, and may begin on the wreck until then
    expect([t.until(() => site.progress >= 1 && whole(tank)), t.s.wrecks.get(w)!.metal > 40]).toEqual([true, true]);
    expect([t.until(() => !t.s.wrecks.has(w)), b.x < t.x + 20, t.until(() => b.x > t.x + LEG - 20)]).toEqual([true, true, true]);
  });

  test("halts on its way until the work is done", () => {
    for (const what of ["repair", "site", "reclaim"] as const) {
      const t = field(), b = t.put("engineer", 0);
      if (what === "repair") hurt(t.put("bastion", 300, 60)); else if (what === "site") t.put("bastion", 300, 60, 0, 0.1); else t.wreck(300, 40, 400);
      t.order(b, "patrol"); expect([what, t.until(() => b.job?.kind === what)]).toEqual([what, true]);
      t.run(10); const at = b.x; t.run(60);
      expect([what, b.job?.kind, Math.abs(b.x - at) < 1]).toEqual([what, what, true]);
    }
  });

  test("out of metal, it takes the wrecks beside a site first, and goes back to the site with the metal", () => {
    const t = field(), b = t.put("engineer", 0), site = t.put("fusion", 40, 60, 0, 0.1), two = [t.wreck(30, -30, 200), t.wreck(-20, 40, 200)]; t.hoard(null); t.p.metal = 0;
    let turns = 0, was: string | undefined; t.order(b, "patrol"); t.run(1000, () => { const now = b.job?.kind; if (now !== was) turns++; was = now; });
    expect([two.some((w) => t.s.wrecks.has(w)), turns < 8, b.job?.kind, site.progress > 0.2]).toEqual([false, true, "site", true]);
  });

  test("out of metal, it still repairs first, as that costs nothing", () => {
    const t = field(), b = t.put("engineer", 0), tank = hurt(t.put("tank", 40, -40)), w = t.wreck(20, 30, 200); t.hoard(0); t.order(b, "patrol");
    expect([t.until(() => whole(tank)), t.s.wrecks.get(w)!.metal > 180]).toEqual([true, true]);
  });

  test("takes the nearest wreck first", () => {
    for (const first of [0, 1]) {
      const t = field(), b = t.put("engineer", 0), at = [20, 60], two = [t.wreck(at[first]!), t.wreck(at[1 - first]!)]; t.order(b, "patrol");
      expect([first, t.until(() => two.some((w) => !t.s.wrecks.has(w))), two.map((w) => t.s.wrecks.has(w))]).toEqual([first, true, [first === 1, first === 0]]);
    }
  });

  test("leaves its way for nothing, and the enemy's things alone", () => {
    const t = field(), b = t.put("engineer", 0), far = t.wreck(300, 130), tank = hurt(t.put("tank", 300, -130)), foe = hurt(t.put("solar", 300, 50, 1));
    t.order(b, "patrol"); let off = 0; t.run(400, () => { off = Math.max(off, Math.abs(b.z - t.z)); });
    expect([off < 45, b.hp, t.s.wrecks.has(far), whole(tank), whole(foe)]).toEqual([true, b.def.hp, true, false, false]);
  });

  test("leaves a wreck while there is no room for its metal", () => {
    const t = field(), b = t.put("engineer", 0), w = t.wreck(200, 30); t.hoard(t.p.capM);
    t.order(b, "patrol");
    expect([t.until(() => b.x > t.x + LEG - 20), t.s.wrecks.get(w)?.metal]).toEqual([true, 60]);
    t.hoard(300); expect(t.until(() => !t.s.wrecks.has(w))).toBe(true);
  });

  test("with the store all but full it finishes filling it, then walks on and does not stop and start", () => {
    const t = field(), b = t.put("engineer", 0), w = t.wreck(200, 30, 400); t.order(b, "patrol");
    t.hoard(t.p.capM * 0.5); expect(t.until(() => b.job?.kind === "reclaim")).toBe(true);
    t.hoard(t.p.capM * 0.95); t.run(20); expect(b.job?.kind).toBe("reclaim");
    t.hoard(t.p.capM); t.run(2); expect(b.job).toBeNull();
    t.hoard(t.p.capM * 0.95); t.run(20); expect([b.job, t.s.wrecks.has(w)]).toEqual([null, true]);
  });

  test("two of them mend each other and both go on", () => {
    const t = field(), two = [hurt(t.put("engineer", 0)), hurt(t.put("engineer", 0, 30))]; for (const b of two) t.order(b, "patrol");
    expect([t.until(() => two.every(whole)), t.until(() => two.every((b) => b.x > t.x + LEG - 20), 600)]).toEqual([true, true]);
  });

  test("an armed one shoots first", () => {
    const t = field(), b = t.put("armed_engineer", 0), w = t.wreck(200, 40), foe = t.put("solar", 200, -40, 1); t.order(b, "patrol");
    expect([t.until(() => foe.dead), t.s.wrecks.get(w)?.metal]).toEqual([true, 60]);
    expect(t.until(() => !t.s.wrecks.has(w))).toBe(true);
  });

  test("sent with a move or an attack, it stops for nothing", () => {
    for (const how of ["move", "attackMove"] as const) {
      const t = field(), b = t.put("engineer", 0), w = t.wreck(200, 40), tank = hurt(t.put("tank", 300, 40)); t.order(b, how);
      expect([how, t.until(() => b.x > t.x + LEG - 20), t.s.wrecks.get(w)?.metal, whole(tank)]).toEqual([how, true, 60, false]);
    }
  });
});
