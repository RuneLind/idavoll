/**
 * A match in which one side holds its base while larger and larger waves come in. The waves belong to a second side that
 * has no commander, no buildings and no income: only what is sent. Nothing here is left to chance, and it hangs on the
 * match alone, so the same orders on the same map give the same match again.
 */
import { BARE, CELL, DEFS, isCommander, type DefId, type OutsetName } from "./defs.ts";
import type { GameMap } from "./map.ts";
import { INF, type Nav } from "./nav.ts";
import { gap, type Command, type Sim, type Unit } from "./sim.ts";

/** From how many directions they come. On an ordinary map those are corners. */
export const WAYS = [1, 2, 3] as const;
export type Ways = (typeof WAYS)[number];
export const isWays = (n: unknown): n is Ways => (WAYS as readonly unknown[]).includes(n);
/** The side that holds its base, and the one the waves belong to. */
export const HOLDS = 0, SENT = 1;

/** When they come, in ticks, and what one is worth in metal: `base` times its number to the power of `grows`, and `late` times more for each after number `from`. `most`: units of theirs on the map at once. */
export const RULES = { first: 1800, every: 600, base: 200, grows: 1.7, from: 15, late: 1.1, most: 1000 } as const;
/** Whoever begins with an economy earns 1.5 to 3 times as much before the first wave, so that one is worth this much more, in metal. It is a quarter less for each wave after it, and nothing from number 5 on: if it is larger with a small economy or lasts longer, a script that plays at normal holds fewer waves. */
export const MORE: Record<OutsetName, number> = { bare: 0, economy: 150, big: 1000 };
/** Shares of the metal of a wave: for giants, half of it for Jotuns when that is enough for one; for Draugrs, of what is left after those, and how much less of them at a time when there are too many; and for what hits aircraft, from which wave on and until which one the light one does. */
const GIANTS = 0.35, HORDE = 0.5, LESS = 0.05, ANTI_AIR = { share: 0.15, from: 3, light: 10 };
/** How many get an order together, how many aircraft go for one building, and the ticks between two looks for those who stand idle. */
const GROUP = 60, SQUAD = 8, LOOK = 50;
/** Ticks between two looks for those who are lost, and how far one has to get in that time not to be. */
const LONG = 200, NOWHERE = 100;
/** How near the middle of its own way in one has been sent far enough: a little more than half as wide as that is. If all had to get to the middle a big wave would jam there. */
const THERE = 110;

type At = { x: number; z: number };
type Some = [DefId, number][];
/** `queue`: after what they have been told before. `slots`, when empty: all to the same place, and not each to one of its own beside it. */
type How = { queue?: boolean; slots?: [] };
const d2 = (a: At, b: At) => Math.hypot(a.x - b.x, a.z - b.z);

export const metalOf = (n: number, outset: OutsetName = BARE): number => RULES.base * n ** RULES.grows * RULES.late ** Math.max(0, n - RULES.from) + (MORE[outset] * Math.max(0, 5 - n)) / 4;
/** Which waves bring aircraft, for about half their metal, and which bring giants. */
export const byAir = (n: number): boolean => n % 10 === 5, withGiants = (n: number): boolean => n >= 10 && !byAir(n);
const mix = (n: number): [DefId, number][] =>
  byAir(n) ? [["bomber", 0.35], ["fighter", 0.1], ["raider", 0.2], ["tank", 0.35]]
  : n < 4 ? [["raider", 1]]
  : n < 7 ? [["raider", 0.5], ["tank", 0.5]]
  : n < 11 ? [["raider", 0.25], ["tank", 0.5], ["artillery", 0.25]]
  : [["raider", 0.2], ["tank", 0.3], ["heavy_tank", 0.3], ["artillery", 0.2]];

const many = (some: Some) => some.reduce((n, [, c]) => n + c, 0);
/** What a wave brings. @param room for how many there is room. If that is too little, some of the Draugrs come as fewer and heavier ones for the same metal, and if it still is, the cheapest stay away */
export function bring(n: number, room: number = RULES.most, outset: OutsetName = BARE): Some {
  const whole = metalOf(n, outset);
  let out = pick(n, whole, HORDE);
  for (let share = HORDE - LESS; share > -LESS / 2 && many(out) > room; share -= LESS) out = pick(n, whole, Math.max(0, share));
  if (many(out) > room) {
    out.sort(([a], [b]) => DEFS[b].metal - DEFS[a].metal);
    for (const s of out) { s[1] = Math.min(s[1], Math.max(0, room)); room -= s[1]; }
  }
  return out.filter(([, c]) => c > 0);
}
function pick(n: number, whole: number, horde: number): Some {
  const out: Some = [];
  let left = whole;
  const add = (id: DefId, count: number) => { if (count > 0) out.push([id, count]); };
  if (withGiants(n)) {
    const { jotun, fenrir } = DEFS, big = Math.floor((whole * GIANTS) / 2 / jotun.metal), small = Math.floor((whole * GIANTS - big * jotun.metal) / fenrir.metal);
    add("jotun", big); add("fenrir", small); left -= big * jotun.metal + small * fenrir.metal;
  }
  if (!byAir(n)) { const count = Math.round((left * horde) / DEFS.draugr.metal); add("draugr", count); left -= count * DEFS.draugr.metal; }
  if (n >= ANTI_AIR.from && !byAir(n)) { const id = n > ANTI_AIR.light ? "heavy_flak" : "flak", count = Math.round((whole * ANTI_AIR.share) / DEFS[id].metal); add(id, count); left -= count * DEFS[id].metal; }
  for (const [id, share] of mix(n)) add(id, Math.round((Math.max(0, left) * share) / DEFS[id].metal));
  return out;
}

/** What there is in it that one has to be ready for. With little room a wave can have lost its aircraft. */
export const special = (some: Some): "aircraft" | "giants" | undefined => (some.some(([id]) => DEFS[id].cls === "air") ? "aircraft" : some.some(([id]) => id === "fenrir" || id === "jotun") ? "giants" : undefined);

/** How far each cell is from a place on foot, in steps along the grid, as if no building stood anywhere. -1: one cannot walk there. */
function steps({ size: { cols }, blocked }: GameMap, from: number): Int32Array {
  const dist = new Int32Array(cols * cols).fill(-1), q = [from];
  dist[from] = 0;
  for (let h = 0; h < q.length; h++) for (const d of [1, -1, cols, -cols]) { const c = q[h]! + d; if (c >= 0 && c < dist.length && dist[c]! < 0 && !blocked[c]) { dist[c] = dist[q[h]!]! + 1; q.push(c); } }
  return dist;
}
const cellOf = ({ size: { cols } }: GameMap, p: At) => Math.floor(p.z / CELL) * cols + Math.floor(p.x / CELL);
const middle = ({ size: { cols } }: GameMap, c: number): At => ({ x: ((c % cols) + 0.5) * CELL, z: (Math.floor(c / cols) + 0.5) * CELL });

/** Where they come from. A land made for them says so itself. On an ordinary map it is the corner farthest from the base, then the two beside it. Each is the nearest place to that corner from which one can walk to the base. */
export function doors(map: GameMap, ways: Ways): At[] {
  if (map.doors.length) return map.doors.slice(0, ways);
  const { world } = map.size, home = map.starts[HOLDS]!, walk = steps(map, cellOf(map, home));
  return [map.starts[SENT]!, { x: world - home.x, z: home.z }, { x: home.x, z: world - home.z }].slice(0, ways).map((corner) => {
    let best = map.starts[SENT]!, least = Infinity;
    walk.forEach((d, c) => { if (d < 0) return; const at = middle(map, c), far = d2(at, corner); if (far < least) { least = far; best = at; } });
    return best;
  });
}

export class Waves {
  /** the last one that came */
  n = 0;
  readonly doors: At[];
  /** the cells around each of these, the nearest on foot first: there they stand when they come. On a land with ways in only those with a road through their own, so nobody begins behind the line either */
  private rooms: number[][];
  /** where those on foot were at the last look for the lost */
  was = new Map<number, At>();

  /** @param order gives them an order that is not for the recording: it follows from the match. came: a wave is there */
  constructor(private sim: Sim, readonly ways: Ways, private order: (cmd: Command) => void, private came: (us: Unit[]) => void) {
    const { map } = sim;
    this.doors = doors(map, ways);
    this.rooms = this.doors.map((d, k) => { const far = steps(map, cellOf(map, d)); return [...far.keys()].filter((c) => far[c]! >= 0 && (map.roads[c] ?? k) === k).sort((a, b) => far[a]! - far[b]! || a - b); });
  }

  /** A wave is held when the next one comes and the commander still lives. */
  get held(): number { return Math.max(0, this.n - 1); }
  /** the tick of the next one */
  get next(): number { return RULES.first + this.n * RULES.every; }
  /** How many of them are on the map. */
  get left(): number { return this.theirs().length; }
  /** What the next one brings, as it is now: there is room for more when some of these fall. */
  get coming(): Some { return bring(this.n + 1, RULES.most - this.left, this.sim.outset); }
  private theirs(): Unit[] { return this.sim.units.filter((u) => u.owner === SENT && !u.dead); }

  /** Call once in every step, before anything moves. */
  step(): void {
    const { sim } = this;
    this.within();
    if (sim.over) return;
    if (sim.tick >= this.next) this.send();
    else if (sim.tick % LOOK === 0) this.look();
  }

  private send(): void {
    const { sim, doors } = this, home = sim.map.starts[HOLDS]!, all = this.coming.flatMap(([id, count]) => Array<DefId>(count).fill(id)), sent: Unit[] = [];
    this.n++;
    doors.forEach((_, k) => {
      const room = this.rooms[k]!, us: Unit[] = [];
      let i = 0;
      for (const id of all.filter((_, j) => j % doors.length === k)) {
        while (i < room.length - 1 && sim.nav.blocked(room[i]!)) i++; // a building of the other side can stand there
        const { x, z } = middle(sim.map, room[i++] ?? room[0]!), u = sim.spawn(id, SENT, x, z, 1);
        u.heading = u.pheading = u.turret = u.pturret = Math.atan2(home.x - x, home.z - z);
        us.push(u);
      }
      const walk = us.filter((u) => u.def.cls === "ground"), way = doors.length > 1 ? sim.map.passes[k] : undefined;
      if (way) this.tell(walk, way, "attackMove", { slots: [] }); // all to the middle: beside it can be a cliff
      this.attack(walk, home, { queue: !!way });
      // Aircraft do not all go for the commander, or a wave of bombers would end most matches. The buildings farthest out come first.
      const air = us.filter((u) => u.def.cls === "air"), goals = air.length ? this.goals().filter((g) => g.def.cls === "building").sort((a, b) => d2(b, home) - d2(a, home)) : [];
      for (let j = 0; j < air.length; j += SQUAD) this.attack(air.slice(j, j + SQUAD), goals[(j / SQUAD) % Math.max(1, goals.length)] ?? home);
      sent.push(...us);
    });
    this.came(sent);
  }

  /**
   * With several directions those on foot are sent to the middle of their own way in first. By another one the base can be only
   * a little farther, and then a few towers in their own would send them all there. Whoever is near it is done with that,
   * and so is whoever is behind the line, by whichever way: else one who fights its way in would go back when its target falls.
   */
  private within(): void {
    const { sim } = this, { roads } = sim.map;
    for (const u of sim.units) {
      const [o, then] = u.owner === SENT ? u.orders : [];
      if (then && o?.t === "attackMove" && (roads[sim.nav.cell(u.x, u.z)]! < 0 || d2(u, { x: o.fx!, z: o.fz! }) < THERE)) u.orders.shift();
    }
  }

  /** What they go for when nothing else is to be done. */
  private goals(): Unit[] { return this.sim.units.filter((u) => u.owner === HOLDS && !u.dead && (u.def.cls === "building" || isCommander(u.def))); }
  private attack(us: Unit[], at: At, how: How = {}): void { this.tell(us, at, "attackMove", how); }
  private tell(us: Unit[], { x, z }: At, t: "attackMove" | "move", how: How = {}): void { for (let i = 0; i < us.length; i += GROUP) this.order({ c: "order", units: us.slice(i, i + GROUP).map((u) => u.id), order: { t, x, z }, ...how }); }
  /** Is there no way on foot? What stands on a building's place walks to the nearest one that is free. */
  private noWay({ x, z }: At, to: At): boolean {
    const { nav } = this.sim, here = nav.cell(x, z), there = nav.nearestFree(to.x, to.z);
    return there < 0 || nav.field(there, here).dist[here]! >= INF;
  }
  /** Since the last time this was asked: who has got nowhere, and has nothing to shoot at? One who sees a building on a cliff stops for it, also when no way leads near enough. */
  private lost(us: Unit[]): Unit[] {
    const { was, sim } = this, on = us.filter((u) => u.def.cls === "ground");
    this.was = new Map(on.map((u) => [u.id, { x: u.x, z: u.z }]));
    return on.filter((u) => { const at = was.get(u.id), v = sim.get(u.target); return !!at && d2(at, u) < NOWHERE && !(v && gap(u, v) <= u.def.weapon!.range); });
  }

  /**
   * Those who stand idle go on to the nearest building, or to the commander. One who finds no way counts as having arrived, so
   * a base with no way in would stop them all. Then those on foot go for what stands in the way. Those who are lost go
   * there too, or to the commander, and stop for nothing until they are there.
   */
  private look(): void {
    const { sim } = this, us = this.theirs(), lost = sim.tick % LONG ? [] : this.lost(us), idle = us.filter((u) => !u.orders.length && !u.target && !lost.includes(u));
    const boss = sim.commander(HOLDS), walkers = idle.filter((u) => u.def.cls === "ground"), first = walkers[0] ?? lost[0], by = new Map<Unit, Unit[]>();
    const shut = !!first && !!boss && this.noWay(first, boss), gate = shut ? this.gate(first, boss) : boss;
    if (gate) this.tell(lost, gate, "move");
    if (shut) this.attack(walkers, gate!);
    const goals = this.goals();
    for (const u of shut ? idle.filter((v) => v.def.cls === "air") : idle) {
      let best: Unit | undefined;
      for (const g of goals) if (!best || d2(g, u) < d2(best, u)) best = g;
      if (best) by.set(best, [...(by.get(best) ?? []), u]);
    }
    for (const [g, all] of by) this.attack(all, g);
  }

  /** The last free place before the first building, on the way there would be with no buildings at all. */
  private gate(from: At, to: At): At {
    const { sim } = this, { cols } = sim.map.size, far = steps(sim.map, cellOf(sim.map, to));
    let at = cellOf(sim.map, from);
    while (far[at]! > 0) { const next = [1, -1, cols, -cols].map((d) => at + d).find((c) => far[c] === far[at]! - 1); if (next === undefined || sim.nav.occupied[next]) break; at = next; }
    return middle(sim.map, at);
  }
}
