/**
 * Lands made for holding a base against waves. An ordinary map is the same from both ends, so that two sides have it equally
 * good. Here there is one base, behind something nobody on foot gets over, with as many ways in as there are directions
 * that waves come from. Nothing in a fight depends on height, and cliffs and water stop walkers but no shots, so what such a
 * land decides is where the attackers must walk. More of the metal lies on the inside too: on an ordinary map most of it
 * is spread out where the other base would have been.
 */
import { CELL, HSTEP, OPEN, SIZES, USUAL, type LandName, type Size, type SizeName } from "./defs.ts";
import { flatten, flood, generateMap, heightAt, mix, passability, roomAt, smooth, type GameMap } from "./map.ts";
import { Nav } from "./nav.ts";
import { Rng, makeNoise } from "./rng.ts";

type At = { x: number; z: number };
type Made = Exclude<LandName, typeof OPEN>;
/** `r`: how far the barrier is from the base, and `thick` it is. `apart`: the angle from the first way in to each of the others. `outer`: a second ridge far out, with wide gaps, one for each way in if there are several. */
const SHAPES: Record<Made, { water?: true; middle?: true; r: number; thick: number; apart: number; outer?: true }> = {
  utgard: { r: 520, thick: 120, apart: 0.78, outer: true },
  bifrost: { r: 520, thick: 230, apart: 0.78, water: true },
  midgard: { r: 440, thick: 120, apart: (Math.PI * 2) / 3, middle: true },
};
/** `wide`: a way in, from cliff foot to cliff foot. `corner`: how far a base in a corner is from both edges. `inside`, `outside`: metal spots beside the three at the start. `least`: with fewer in all it tries again. */
const WAY = { wide: 180, even: 14 }, CORNER = 400, METAL = { inside: 6, outside: 12, least: 15 };
/** On the hardest land about two tries in three fail. With this many no number of a map is without one. */
const TRIES = 200;
/** Cells that must be free on each side of the middle of a way in, all the way from where the waves come: a giant is 40 wide. */
const CLEAR = 1;

/** The map with this number, on the land that was asked for. @param ways from how many directions waves come. An ordinary map does not depend on it */
export function mapOf(seed: number, size: SizeName = USUAL, land: LandName = OPEN, ways = 1): GameMap {
  if (land === OPEN) return generateMap(seed, size);
  for (let attempt = 0; attempt < TRIES; attempt++) { const m = attemptAt(seed, SIZES[size], land, ways, attempt); if (m) return m; }
  throw new Error(`no playable map for seed ${seed} on ${land}`);
}

function attemptAt(seed: number, size: Size, land: Made, ways: number, attempt: number): GameMap | null {
  const { world, cols, grid } = size, W = grid + 1, long = world / SIZES[USUAL].world, { water: wet, middle, r: R, thick, apart, outer } = SHAPES[land];
  const { fbm, noise } = makeNoise(seed * 7919 + attempt * 104729 + 77), rng = new Rng(seed * 31337 + attempt * 271 + 9);
  const end = () => (rng.next() < 0.5 ? CORNER : world - CORNER), home: At = middle ? { x: world / 2, z: world / 2 } : { x: end(), z: end() };
  const from = (p: At) => Math.hypot(p.x - home.x, p.z - home.z), edge = (p: At) => Math.min(p.x, p.z, world - p.x, world - p.z);

  // The first way in is towards the middle of the map, and the others are to its sides.
  const first = middle ? rng.range(0, Math.PI * 2) : Math.atan2(world / 2 - home.z, world / 2 - home.x) + rng.range(-0.22, 0.22);
  const barrier = (a: number) => R + (noise(Math.cos(a) * 2 + 9, Math.sin(a) * 2 + 9) - 0.5) * 170;
  const ray = (a: number) => ({ c: Math.cos(a), s: Math.sin(a), r: barrier(a) }), on = ({ c, s }: { c: number; s: number }, d: number): At => ({ x: home.x + c * d, z: home.z + s * d });
  const rays = [first, first + apart, first - apart].slice(0, ways).map(ray), passes = rays.map((q) => on(q, q.r));
  if (passes.some((p) => edge(p) < 130)) return null;
  /** How far a place is from the middle line of the nearest of these, and how far along it, counted from the barrier. */
  const beside = (x: number, z: number, all: readonly { c: number; s: number; r: number }[]) => {
    let side = Infinity, along = 0;
    for (const { c, s, r } of all) { const f = (x - home.x) * c + (z - home.z) * s, d = Math.abs((z - home.z) * c - (x - home.x) * s); if (f > 0 && d < side) { side = d; along = f - r; } }
    return { side, along };
  };
  const far = 1080 * long, gaps = ways > 1 ? rays : [first + 0.42, first - 0.42, first + 0.05].map(ray);

  const shape = (x: number, z: number): number => {
    const d = from({ x, z }), a = Math.atan2(z - home.z, x - home.x), rough = (n: number, x0: number, z0: number) => noise(x / n + x0, z / n + z0) - 0.5;
    let f = (fbm(x / 430 + 3, z / 430 + 5, 4) - 0.5) * 1.75 + 0.5;
    f = mix(f, 0.45, 0.75 * (1 - smooth(R - 160, R + 60, d))); // the inside is for building on
    f += (1 - smooth(0, 110, edge({ x, z }))) * 0.35; // mountains around the rim, as on an ordinary map
    const level = f * 3, k = Math.floor(level), ramp = smooth(0.36, 0.56, noise(x / 150 + 40, z / 150 + 60));
    let h = (mix(k + smooth(0.38, 0.62, level - k), level, ramp) - 0.62) * 42 + rough(38, 0, 0) * 6;
    const { side, along } = beside(x, z, rays), half = WAY.wide / 2 + rough(45, 1, 8) * 14, out = d - barrier(a) + rough(60, 7, 3) * 34;
    h = mix(h, WAY.even, (1 - smooth(half + 10, half + 110, side)) * (1 - smooth(thick / 2 + 90, thick / 2 + 260, Math.abs(along)))); // even ground before a way in and behind it
    const shut = (1 - smooth(thick / 2 - 14, thick / 2 + 14, Math.abs(out))) * smooth(half - 2, half + 20, side);
    h = wet ? mix(h, -16 + rough(50, 0, 0) * 8, shut) : h + shut * (62 + rough(55, 4, 0) * 34);
    if (outer) {
      const off = Math.abs(d - far - (noise(Math.cos(a) * 3 + 2, Math.sin(a) * 3 + 5) - 0.5) * 200), gap = beside(x, z, gaps).side;
      h += (1 - smooth(34, 62, off)) * smooth(105, 135, gap) * 55;
      h = mix(h, WAY.even, (1 - smooth(105, 200, gap)) * (1 - smooth(90, 220, off)) * 0.9);
    }
    return h;
  };
  const heights = new Float32Array(W * W), H = { size, heights };
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) heights[j * W + i] = shape(i * HSTEP, j * HSTEP);
  flatten(H, home, 180, 330, WAY.even);
  // Waves come in straight out from each way in, as far as the map goes.
  const doors = rays.map((q) => { let d = q.r; while (edge(on(q, d + CELL)) >= 150) d += CELL; return on(q, d); });
  for (const p of doors) flatten(H, p, 60, 160, 12);

  // Metal: three at the start, more on the inside, and the rest outside, where it has to be held.
  const cell = (p: At) => Math.floor(p.z / CELL) * cols + Math.floor(p.x / CELL), snap = (v: number) => Math.round(v / CELL) * CELL;
  const walk = flood(cols, passability(size, heights).blocked, home), spots: At[] = [], base = rng.range(0, Math.PI * 2);
  for (let k = 0; k < 3; k++) { const a = base + (k * Math.PI * 2) / 3 + rng.range(-0.3, 0.3); spots.push({ x: snap(home.x + Math.cos(a) * 112), z: snap(home.z + Math.sin(a) * 112) }); }
  const seek = (many: number, near: number, most: number, room: number): boolean => {
    for (let t = 0; t < size.tries && many; t++) {
      const p = { x: snap(rng.range(130, world - 130)), z: snap(rng.range(130, world - 130)) }, d = from(p), { side, along } = beside(p.x, p.z, rays);
      if (d < near || d > most || heightAt(H, p.x, p.z) < 6 || !roomAt(cols, walk, p) || (side < 90 && Math.abs(along) < 200) || spots.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < room)) continue;
      spots.push(p); many--;
    }
    return !many;
  };
  if (!seek(METAL.inside, 210, R - 130, 120)) return null;
  seek(Math.round(METAL.outside * long * long), R + 170, Infinity, 190);
  for (const p of spots.slice(3)) flatten(H, p, 26, 62, 6);

  const { blocked, water } = passability(size, heights), reach = flood(cols, blocked, home);
  if (spots.length < METAL.least || !spots.every((p) => roomAt(cols, reach, p))) return null;
  const across = (i: number, all: typeof rays) => { const { side, along } = beside(((i % cols) + 0.5) * CELL, (Math.floor(i / cols) + 0.5) * CELL, all); return side < WAY.wide / 2 + 40 && Math.abs(along) < 24; };
  /** Where one gets to from home with these ways in shut. `clear`: only where there is room to both sides. */
  const without = (shut: typeof rays, clear: number) => {
    const no = blocked.slice();
    for (let i = 0; i < no.length; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      if (across(i, shut)) no[i] = 1;
      for (let z = -clear; z <= clear && !no[i]; z++) for (let x = -clear; x <= clear; x++) if (c + x < 0 || c + x >= cols || r + z < 0 || r + z >= cols || blocked[i + z * cols + x]) no[i] = 1;
    }
    return flood(cols, no, home);
  };
  const inside = without(rays, 0), count = (all: Uint8Array) => all.reduce((n, v) => n + v, 0);
  if (doors.some((p) => inside[cell(p)])) return null; // there is a way in that was not meant to be
  if (rays.some((q, i) => !without(rays.filter((o) => o !== q), CLEAR)[cell(doors[i]!)])) return null; // each way in is one
  if (count(inside) < 1300 || count(reach) < cols * cols * 0.36) return null;
  const roads = roadsHome(new Nav(blocked), cell(home), (i) => rays.findIndex((q) => across(i, [q])));
  if (doors.some((p, i) => roads[cell(p)] !== i)) return null; // or two directions come in through one, and nobody through the other
  return { seed, size, heights, blocked, water, land, roads, starts: [home, doors[0]!], front: on(rays[0]!, world / 2), passes, doors, spots: spots.map((p, i) => ({ id: `m${i + 1}`, ...p })) };
}

/** For each cell one can stand on: which way in the road home from it goes through, or -1 when it is behind the line or there is no road. @param at the way in that a cell lies in, or -1 */
function roadsHome(nav: Nav, home: number, at: (cell: number) => number): Int8Array {
  const field = nav.field(home), NEW = -2, roads = new Int8Array(field.dist.length).fill(NEW);
  for (let i = 0; i < roads.length; i++) {
    const road: number[] = [];
    let c = i;
    while (roads[c] === NEW) { const next = nav.down(field, c); if (next === c) roads[c] = -1; else { road.push(c); c = next; } }
    for (let way = roads[c]!; road.length; roads[c] = way) { c = road.pop()!; if (way < 0) way = at(c); }
  }
  return roads;
}
