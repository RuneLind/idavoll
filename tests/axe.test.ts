import { expect, test } from "bun:test";
import { BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { tiltAt } from "../src/render/camera.ts";
import { KICK } from "../src/render/kit.ts";
import { model } from "../src/render/models.ts";
import { CELL, DEFS, DEF_IDS, type DefId } from "../src/sim/defs.ts";
import { Sim, type Unit } from "../src/sim/sim.ts";

// Where the spark of an axe is, for all that a Draugr can strike, from all sides, on level land and on slopes.
const sim = new Sim(7, [{ name: "a" }, { name: "b" }]), u = sim.spawn("draugr", 1, 0, 0, 1), AT = 1000, SIDES = 16, SLOPES = [0, 0.35, -0.35];
const targets = DEF_IDS.filter((id) => DEFS[id].cls !== "air"), reach = (id: DefId) => DEFS.draugr.weapon!.range + DEFS[id].radius * 0.7;
/** The nearest that it can stand on that side: outside the square of a building, and beside a unit. */
const near = (id: DefId, sin: number, cos: number) => { const { size, radius } = DEFS[id]; return size ? (size * CELL) / 2 / Math.max(Math.abs(sin), Math.abs(cos)) : radius + u.def.radius; };

/** Lets it strike from that side, and gives the place of the spark as seen from the target. The land rises by `slope` from the target towards the Draugr. */
function strike(id: DefId, turn: number, d: number, slope: number) {
  const sin = Math.sin(turn), cos = Math.cos(turn), land = (x: number, z: number) => 50 + ((x - AT) * sin + (z - AT) * cos) * slope;
  sim.height = land; const v = { ...sim.spawn("engineer", 0, AT, AT, 1), def: DEFS[id], hp: 1e6, x: AT, y: 50, z: AT } as Unit; Object.assign(u, { x: AT + sin * d, y: land(AT + sin * d, AT + cos * d), z: AT + cos * d, turret: turn + Math.PI });
  sim.fx.length = 0; sim["fire"](u, v); const f = sim.fx.find((e) => e.k === "muzzle")!; if (f.k !== "muzzle") throw new Error("no blow");
  return { x: f.x - AT, y: f.y - 50, z: f.z - AT, away: Math.hypot(f.x - AT, f.z - AT), over: f.y - land(f.x, f.z), high: v.def.height };
}
/** From where it strikes: as far off as it can, half way, and close by. From a corner of a large building it cannot at all. */
const from = (id: DefId, turn: number) => { const least = near(id, Math.sin(turn), Math.cos(turn)), most = reach(id); return least > most ? [] : [most, (most + least) / 2, least]; };
const each = (see: (id: DefId, turn: number, d: number, slope: number) => string | false) => targets.flatMap((id) => Array.from({ length: SIDES }, (_, i) => (i / SIDES) * Math.PI * 2).flatMap((turn) => from(id, turn).flatMap((d) => SLOPES.flatMap((slope) => { const bad = see(id, turn, d, slope); return bad ? [`${id} from ${Math.round((turn * 180) / Math.PI)}°, ${d.toFixed(1)} away, slope ${slope}: ${bad}`] : []; }))));

test("the spark of an axe is over the ground, no higher than the axe or the middle of what it strikes, and between the two", () => {
  expect(each((id, turn, d, slope) => { const s = strike(id, turn, d, slope), axe = d * slope + u.def.height * 0.8; return s.over < 1.9 ? `${s.over.toFixed(1)} over the ground` : s.y > Math.max(Math.min(axe, s.high * 0.45), s.y - s.over + 2) + 0.01 ? "too high" : s.away > d ? "behind the Draugr" : s.away > near(id, Math.sin(turn), Math.cos(turn)) + 4 ? "in the air" : d - s.away > 0 && s.away < Math.min(DEFS[id].radius, d - u.def.radius) - 0.01 ? "inside" : false; })).toEqual([]);
});

test("the spark of an axe is not hidden by what it strikes, seen from the side of the Draugr", () => {
  // without the barrel: it hides what lies in one line with it, and it turns
  const ray = new Raycaster(), seen = new MeshBasicMaterial({ side: DoubleSide }), meshes = new Map(targets.map((id) => { const m = model(id); return [id, [m.body, m.turret].flatMap((g, i) => { if (!g) return []; const { start, count } = (g.userData.lod as { start: number; count: number }[])[2]!; const its = new BufferGeometry().copy(g), info = g.getAttribute("info"); its.setIndex([...g.index!.array.slice(start, start + count)].filter((c) => info.getW(c) !== KICK)); const at = new Mesh(its, seen); if (i) at.position.set(0, m.ty ?? 0, m.tz ?? 0); at.updateMatrixWorld(); return [at]; })]; }));
  expect(each((id, turn, d, slope) => {
    if (slope || Math.cos(turn) < -0.01 || d < near(id, Math.sin(turn), Math.cos(turn)) + u.def.radius) return false; // the camera looks from +z. Close by there is no room between the two
    const s = strike(id, turn, d, 0), gone = [120, 500].filter((dist) => { const t = tiltAt(dist); return [0, -1.2, 1.2].every((side) => { ray.set(new Vector3(s.x + side, s.y, s.z), new Vector3(0, Math.sin(t), Math.cos(t))); return ray.intersectObjects(meshes.get(id)!).length > 0; }); }); // a spark is wider than a barrel
    if (id === "engineer_2" && turn === 0 && gone.join() === "500") return false; // its crane does, in the one line that it points along
    return gone.length > 0 && `hidden from ${gone}`;
  })).toEqual([]);
}, 20_000); // four seconds by itself, and longer beside other tests

test("a blow at a target in the very same place has its spark there", () => { const s = strike("tank", 0, 0, 0); expect([s.x, s.z, s.y > 0]).toEqual([0, 0, true]); });
