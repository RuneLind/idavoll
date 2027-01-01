/** Unit and building tables. Everything about balance lives here. */

export const TICK = 0.1; // seconds per sim step
export const CELL = 16; // nav / footprint cell
export const HSTEP = 8; // from one height of the land to the next

/**
 * How large a map can be, the usual size first. A name has no `_`, which parts the name of a recording's folder. `called`: its name in the menu. `world`: its edge in units, a multiple of 256, so that a sector has whole cells. `spots`: metal
 * spots at most. `tries`: how often it looks for a place for one. `dot`: how many units one dot in the pictures of the land
 * is wide: 1, 2, 4 or 8. They take memory by the area, so a very large map may want them coarser. `minutes`: how long
 * scripts/llm-match.ts plays when it is not told.
 */
const TABLE = {
  normal: { called: "Normal", world: 2048, spots: 28, tries: 900, dot: 1, minutes: 12 },
  large: { called: "Large", world: 3072, spots: 50, tries: 2000, dot: 1, minutes: 25 },
};
export type SizeName = keyof typeof TABLE;
export type Size = ReturnType<typeof sized>;
/** What whoever says no size means: a setup, a log or a page from before there was a choice. */
export const USUAL: SizeName = "normal";
/** With all that follows from it. Nobody asks which size a map has: what depends on it is a number here, or is worked out from one. */
function sized(name: SizeName) {
  const t = TABLE[name], long = t.world / TABLE[USUAL].world, area = long ** 2;
  return {
    name, ...t,
    /** cells along an edge */ cols: t.world / CELL, /** heights along an edge, but for the last */ grid: t.world / HSTEP,
    /** tries for bushes and for stones */ bushes: 7000 * area, stones: 15000 * area,
    /** camera distance at which all of it is on the screen, and the one from which on one looks at the map as a whole */ farthest: 2750 * long, overview: 1500 * long,
    /** where the camera begins when it flies down to the commander */ opening: 2400 * long,
    /** turns a model gets. A forgotten tab must not talk to it all night */ turns: 1500 * long,
  };
}
export const SIZES = Object.fromEntries((Object.keys(TABLE) as SizeName[]).map((k) => [k, sized(k)])) as Record<SizeName, Size>;
/** Is it the name of a size? For what comes from outside: a file, an address, or what the browser has kept. */
export const isSize = (name: unknown): name is SizeName => typeof name === "string" && Object.hasOwn(TABLE, name);

/**
 * What each side can have beside its commander when a match begins, the usual first. `called`: its name in the menu. `mex`, `solar`: how
 * many of each stand there, finished. `factory`: how many level 2 land factories. The solar arrays and the commander together give the energy that one land factory takes at work: of level 1 with four, of level 2 with twelve.
 */
export const OUTSETS = {
  bare: { called: "Commander only", mex: 0, solar: 0, factory: 0 },
  economy: { called: "Small economy", mex: 3, solar: 4, factory: 0 },
  big: { called: "Big economy", mex: 6, solar: 12, factory: 1 },
};
export type OutsetName = keyof typeof OUTSETS;
/** What whoever says nothing of it means, as with `USUAL`. */
export const BARE: OutsetName = "bare";
export const isOutset = (name: unknown): name is OutsetName => typeof name === "string" && Object.hasOwn(OUTSETS, name);

/** What the land is like around a base that is held against waves: see `lands.ts`. `called`: its name in the menu. `lies`: where the base is, for whoever chooses one. `behind`: what is around it, for a model. */
export const LANDS = {
  utgard: { called: "Utgard", lies: "behind a mountain ridge", behind: "a mountain ridge" },
  bifrost: { called: "Bifrost", lies: "behind water, with land bridges", behind: "water" },
  midgard: { called: "Midgard", lies: "in the middle, inside a ring of mountains", behind: "a ring of mountains" },
  open: { called: "Open land", lies: "as against an opponent", behind: "" },
};
export type LandName = keyof typeof LANDS;
/** An ordinary map. What whoever says nothing of it means, as with `USUAL`. */
export const OPEN = "open" satisfies LandName;
export const isLand = (name: unknown): name is LandName => typeof name === "string" && Object.hasOwn(LANDS, name);

export type DefId =
  | "commander" | "commander_2" | "engineer" | "scout" | "raider" | "tank" | "artillery" | "flak" | "mobile_radar" | "heavy_tank" | "sniper" | "engineer_2" | "armed_engineer" | "heavy_flak" | "jotun" | "fenrir" | "eir" | "draugr"
  | "fighter" | "bomber" | "heavy_fighter" | "heavy_bomber"
  | "mex" | "mex_2" | "solar" | "fusion" | "fabricator" | "silo" | "radar" | "radar_2"
  | "land_factory" | "land_factory_2" | "air_factory" | "air_factory_2" | "forge"
  | "laser_tower" | "aa_tower" | "bastion" | "gungnir" | "muspel";

/** A laser and an axe hurt at once. The others send something on its way. */
export type WeaponKind = "laser" | "axe" | "shell" | "arty" | "missile" | "bomb";

export interface WeaponDef {
  kind: WeaponKind;
  range: number;
  minRange?: number;
  damage: number;
  /** what it does to anything that is not a building, when that is another number, smaller or larger. Only for bombs and shells: lasers and missiles do the same to all */
  toUnits?: number;
  reload: number;
  /** projectile speed, unused for lasers and axes */
  speed: number;
  splash: number;
  hits: "ground" | "air" | "both";
}

export interface UnitDef {
  id: DefId;
  name: string;
  /** one line shown to the player and to the LLM */
  role: string;
  cls: "building" | "ground" | "air";
  /** 1 from the start, 2 after an upgrade or by a Sindre, an Eir or a High Jarl, 3 for the Forge and what it makes, and for a Muspel, which takes an Eir */
  level: 1 | 2 | 3;
  /** what this one is an upgrade of. Its price comes on top of that one's */
  from?: DefId;
  metal: number;
  energy: number;
  /** build-power seconds */
  work: number;
  hp: number;
  radius: number;
  height: number;
  speed: number;
  /** radians per second */
  turn: number;
  vision: number;
  radar: number;
  /** footprint edge in cells, buildings only */
  size: number;
  weapon?: WeaponDef;
  build?: { power: number; range: number; options: DefId[] };
  /** how far from the middle of an area it keeps extractors, when it is told to hold one */
  holds?: number;
  /** a builder that goes along with an army and mends whoever is near it, the giants first, also on its way and under fire */
  mends?: true;
  /** what something other than a factory can turn into, and how fast it works on that by itself. It goes on with all else it does */
  grows?: { to: DefId; power: number };
  makes?: { metal: number; energy: number };
  /** burns energy to make metal while energy is plentiful */
  convert?: { energy: number; metal: number };
  store?: { metal: number; energy: number };
  /** nobody can make it: it only comes in waves, and so many that it leaves no wreck */
  horde?: true;
}

/** All that a builder can start. The place in this list is the key, so a building has the same one for every builder. */
export const STRUCTURES: DefId[] = [
  "mex", "solar", "land_factory", "air_factory",
  "laser_tower", "aa_tower", "bastion", "radar",
  "silo", "fabricator", "fusion", "forge",
  "muspel",
];
/** What is above level 1. Only an Eir can start all of it, a Sindre all but the last, and a High Jarl what is of level 2. */
export const BIG_WORKS: DefId[] = ["bastion", "fusion", "forge", "muspel"];
const SMALL_WORKS = STRUCTURES.filter((id) => !BIG_WORKS.includes(id));

/** What the commander is before its upgrade and after it. */
const JARL = {
  cls: "ground", radius: 9, height: 20, speed: 27, turn: 3, vision: 230,
  weapon: { kind: "laser", range: 130, damage: 55, reload: 0.5, speed: 0, splash: 0, hits: "ground" },
  makes: { metal: 2, energy: 30 }, store: { metal: 1000, energy: 1000 },
} satisfies Partial<UnitDef>;

type Spec = Partial<UnitDef> & Pick<UnitDef, "name" | "role" | "cls" | "metal" | "energy" | "work" | "hp" | "radius">;

const spec: Record<DefId, Spec> = {
  commander: {
    name: "Jarl", role: "commander: builds, fights, has the overcharge gun. Lose it and you lose the war",
    ...JARL, metal: 2500, energy: 25000, work: 2500, hp: 4200, build: { power: 10, range: 90, options: SMALL_WORKS }, grows: { to: "commander_2", power: 20 },
  },
  // repair goes by hit points and work, so with as much work as a Jarl it takes a builder as long to mend all of it, and less work would make that faster
  commander_2: {
    name: "High Jarl", role: "commander with almost twice the hit points, that can also start a bastion and a fusion plant. Lose it and you lose the war",
    ...JARL, level: 2, from: "commander", metal: 900, energy: 9000, work: 2500, hp: 8000, build: { power: 10, range: 90, options: STRUCTURES.filter((id) => id !== "forge" && id !== "muspel") },
  },
  engineer: {
    name: "Brokk", role: "builder: constructs, repairs, assists factories, reclaims wrecks",
    cls: "ground", metal: 110, energy: 900, work: 90, hp: 480, radius: 6, height: 9, speed: 36, turn: 3, vision: 170,
    build: { power: 5, range: 80, options: SMALL_WORKS },
  },
  scout: {
    name: "Ratatosk", role: "very fast, long sight, almost no fight",
    cls: "ground", metal: 35, energy: 300, work: 35, hp: 160, radius: 4, height: 5, speed: 78, turn: 5, vision: 270,
    weapon: { kind: "laser", range: 75, damage: 6, reload: 0.7, speed: 0, splash: 0, hits: "ground" },
  },
  raider: {
    name: "Ulv", role: "fast light tank: hunts extractors and engineers, loses to tanks and towers",
    cls: "ground", metal: 100, energy: 850, work: 95, hp: 430, radius: 5.5, height: 7, speed: 54, turn: 3.6, vision: 185,
    weapon: { kind: "laser", range: 95, damage: 22, reload: 0.7, speed: 0, splash: 0, hits: "ground" },
  },
  tank: {
    name: "Huskarl", role: "battle tank: the front line",
    cls: "ground", metal: 220, energy: 1900, work: 190, hp: 1550, radius: 7.5, height: 9, speed: 33, turn: 2.2, vision: 185,
    weapon: { kind: "shell", range: 130, damage: 95, reload: 1.6, speed: 230, splash: 14, hits: "ground" },
  },
  artillery: {
    name: "Mjolnir", role: "long range, outranges every tower but the Gungnir, fragile, cannot hit close targets",
    cls: "ground", metal: 230, energy: 2200, work: 200, hp: 340, radius: 7, height: 10, speed: 29, turn: 2, vision: 160,
    weapon: { kind: "arty", range: 330, minRange: 70, damage: 170, reload: 4.6, speed: 150, splash: 38, hits: "ground" },
  },
  flak: {
    name: "Skjold", role: "mobile anti-air, cannot shoot ground",
    cls: "ground", metal: 125, energy: 1000, work: 110, hp: 560, radius: 6, height: 9, speed: 40, turn: 3, vision: 200,
    weapon: { kind: "missile", range: 230, damage: 48, reload: 0.9, speed: 330, splash: 22, hits: "air" },
  },
  // a script does not make it
  mobile_radar: {
    name: "Vor", role: "mobile radar: shows contacts within 480, so that artillery can shoot at what nobody sees. Unarmed: it keeps behind those it is sent with",
    cls: "ground", metal: 130, energy: 1150, work: 120, hp: 320, radius: 6.5, height: 11, speed: 28, turn: 2.4, vision: 170, radar: 480,
  },
  heavy_tank: {
    name: "Berserk", role: "heavy tank: few and tough, breaks a line of tanks, loses to bastions and to long-range guns behind tanks",
    cls: "ground", level: 2, metal: 700, energy: 6500, work: 560, hp: 4500, radius: 10, height: 12, speed: 27, turn: 1.8, vision: 190,
    weapon: { kind: "shell", range: 145, damage: 250, reload: 1.7, speed: 240, splash: 18, hits: "ground" },
  },
  sniper: {
    name: "Ull", role: "long-range gun: kills heavy tanks from behind your own, slow to reload, loses to crowds and to anything that gets close",
    cls: "ground", level: 2, metal: 520, energy: 5200, work: 430, hp: 700, radius: 7, height: 10, speed: 31, turn: 2, vision: 200,
    weapon: { kind: "laser", range: 270, damage: 1250, reload: 4, speed: 0, splash: 0, hits: "ground" },
  },
  engineer_2: {
    name: "Sindre", role: "heavy builder: builds three times as fast as the small builder, and can start a bastion, a fusion plant and a Forge. Unarmed",
    cls: "ground", level: 2, metal: 300, energy: 2500, work: 240, hp: 900, radius: 7.5, height: 12, speed: 34, turn: 2.6, vision: 180,
    build: { power: 15, range: 90, options: STRUCTURES.filter((id) => id !== "muspel") },
  },
  armed_engineer: {
    name: "Andvari", role: "builder with a gun: holds an area by building and rebuilding extractors there and shooting down the enemy's. Loses to towers and tanks",
    cls: "ground", level: 2, metal: 420, energy: 3800, work: 340, hp: 1700, radius: 7.5, height: 12, speed: 33, turn: 2.6, vision: 190,
    weapon: { kind: "laser", range: 120, damage: 40, reload: 0.7, speed: 0, splash: 0, hits: "ground" },
    build: { power: 8, range: 85, options: SMALL_WORKS }, holds: 400,
  },
  heavy_flak: {
    name: "Heimdall", role: "heavy mobile anti-air: stops bombers and the fighters with them, cannot shoot ground",
    cls: "ground", level: 2, metal: 450, energy: 4000, work: 380, hp: 1900, radius: 8, height: 12, speed: 32, turn: 2.4, vision: 260,
    weapon: { kind: "missile", range: 270, damage: 160, reload: 0.8, speed: 360, splash: 45, hits: "air" },
  },
  jotun: {
    name: "Jotun", role: "experimental walker: slow, enormous, breaks bases",
    cls: "ground", level: 3, metal: 5200, energy: 52000, work: 4200, hp: 34000, radius: 20, height: 50, speed: 21, turn: 1.2, vision: 260,
    weapon: { kind: "laser", range: 215, damage: 520, reload: 0.9, speed: 0, splash: 26, hits: "ground" },
  },
  fenrir: {
    name: "Fenrir", role: "experimental walker: a smaller, cheaper, faster giant",
    cls: "ground", level: 3, metal: 3500, energy: 35000, work: 2800, hp: 15000, radius: 16, height: 30, speed: 44, turn: 2, vision: 240,
    weapon: { kind: "laser", range: 130, damage: 350, reload: 0.7, speed: 0, splash: 22, hits: "ground" },
  },
  eir: {
    name: "Eir", role: "experimental walker that mends all near it, giants first. Follows an army that attacks. Builds four times as fast as a Sindre, also a Muspel. Unarmed",
    cls: "ground", level: 3, metal: 3000, energy: 30000, work: 2400, hp: 13000, radius: 17, height: 36, speed: 30, turn: 1.6, vision: 240,
    build: { power: 60, range: 130, options: STRUCTURES }, mends: true,
  },
  // for the same metal it beats a laser tower, and loses to a Huskarl and a bastion
  draugr: {
    name: "Draugr", role: "attacker that only comes in waves, by the hundred: cheap, fast, and hits hard once it is close",
    cls: "ground", horde: true, metal: 30, energy: 200, work: 30, hp: 330, radius: 4.5, height: 8, speed: 50, turn: 4, vision: 170,
    weapon: { kind: "axe", range: 24, damage: 42, reload: 0.9, speed: 0, splash: 0, hits: "ground" },
  },
  fighter: {
    name: "Hugin", role: "air superiority, only hits aircraft",
    cls: "air", metal: 110, energy: 2400, work: 130, hp: 280, radius: 6, height: 4, speed: 165, turn: 2.6, vision: 230,
    weapon: { kind: "missile", range: 150, damage: 60, reload: 1.1, speed: 420, splash: 0, hits: "air" },
  },
  bomber: {
    name: "Valkyrie", role: "drops heavy bombs on ground targets, dies to anti-air",
    cls: "air", metal: 190, energy: 4200, work: 220, hp: 640, radius: 9, height: 5, speed: 115, turn: 1.5, vision: 190,
    weapon: { kind: "bomb", range: 26, damage: 330, reload: 5.5, speed: 90, splash: 42, hits: "ground" },
  },
  heavy_fighter: {
    name: "Munin", role: "heavy fighter, only hits aircraft: beats fighters, loses to anti-air",
    cls: "air", level: 2, metal: 330, energy: 7200, work: 390, hp: 1600, radius: 8, height: 5, speed: 160, turn: 2.4, vision: 240,
    weapon: { kind: "missile", range: 165, damage: 300, reload: 2, speed: 440, splash: 0, hits: "air" },
  },
  heavy_bomber: {
    name: "Fafnir", role: "slow, heavy bomber for buildings: two break a bastion in one run. Does a sixth of the damage to units and commanders, loses to fighters and anti-air",
    cls: "air", level: 2, metal: 360, energy: 8000, work: 420, hp: 600, radius: 13, height: 7, speed: 70, turn: 1.1, vision: 190,
    weapon: { kind: "bomb", range: 26, damage: 1830, toUnits: 300, reload: 8, speed: 90, splash: 25, hits: "ground" },
  },
  mex: {
    name: "Extractor", role: "+3 metal/s, only on a metal spot",
    cls: "building", metal: 60, energy: 400, work: 60, hp: 750, radius: 16, height: 14, size: 2, vision: 120, makes: { metal: 3, energy: 0 },
    grows: { to: "mex_2", power: 5 },
  },
  // at this price a script that upgrades its extractors won 50% at easy, 60% at normal and 70% at hard against one that does not, on maps 1-420
  mex_2: {
    name: "Deep extractor", role: "+6 metal/s, twice as much as an extractor",
    cls: "building", level: 2, from: "mex", metal: 260, energy: 1200, work: 120, hp: 1500, radius: 16, height: 24, size: 2, vision: 120, makes: { metal: 6, energy: 0 },
  },
  solar: {
    name: "Solar array", role: "+20 energy/s",
    cls: "building", metal: 140, energy: 0, work: 95, hp: 650, radius: 22, height: 9, size: 3, vision: 90, makes: { metal: 0, energy: 20 },
  },
  fusion: {
    name: "Fusion plant", role: "+450 energy/s, expensive, explodes when killed",
    cls: "building", level: 2, metal: 2200, energy: 9000, work: 1500, hp: 3200, radius: 38, height: 30, size: 5, vision: 110, makes: { metal: 0, energy: 450 },
  },
  fabricator: {
    name: "Fabricator", role: "turns 70 energy/s into 1.2 metal/s while energy storage is over half full",
    cls: "building", metal: 90, energy: 1500, work: 110, hp: 420, radius: 16, height: 14, size: 2, vision: 80, convert: { energy: 70, metal: 1.2 },
  },
  silo: {
    name: "Silo", role: "raises storage by 2000 metal and 4000 energy",
    cls: "building", metal: 220, energy: 700, work: 130, hp: 1500, radius: 22, height: 22, size: 3, vision: 80, store: { metal: 2000, energy: 4000 },
  },
  radar: {
    name: "Radar", role: "shows contacts far outside sight range",
    cls: "building", metal: 70, energy: 700, work: 70, hp: 260, radius: 14, height: 34, size: 2, vision: 210, radar: 620,
    grows: { to: "radar_2", power: 5 },
  },
  // the bases are about 2000 apart on a normal map: from home this reaches half way, and not to the enemy's
  radar_2: {
    name: "Long-range radar", role: "shows contacts within 1000, where a radar reaches 620",
    cls: "building", level: 2, from: "radar", metal: 240, energy: 2800, work: 160, hp: 700, radius: 14, height: 34, size: 2, vision: 240, radar: 1000,
  },
  land_factory: {
    name: "Land factory", role: "builds ground units",
    cls: "building", metal: 480, energy: 900, work: 260, hp: 3000, radius: 38, height: 24, size: 5, vision: 150,
    build: { power: 10, range: 0, options: ["engineer", "scout", "raider", "tank", "artillery", "flak", "mobile_radar", "land_factory_2"] },
    store: { metal: 100, energy: 100 },
  },
  land_factory_2: {
    name: "Level 2 land factory", role: "builds ground units, the heavy ones and the heavy builder too, twice as fast",
    cls: "building", level: 2, from: "land_factory", metal: 700, energy: 5000, work: 450, hp: 6000, radius: 38, height: 24, size: 5, vision: 160,
    build: { power: 20, range: 0, options: ["engineer", "scout", "raider", "tank", "artillery", "flak", "heavy_tank", "sniper", "engineer_2", "heavy_flak", "armed_engineer", "mobile_radar"] },
    store: { metal: 100, energy: 100 },
  },
  air_factory: {
    name: "Air factory", role: "builds aircraft",
    cls: "building", metal: 560, energy: 2000, work: 320, hp: 2400, radius: 38, height: 18, size: 5, vision: 150,
    build: { power: 12, range: 0, options: ["fighter", "bomber", "air_factory_2"] }, store: { metal: 100, energy: 100 },
  },
  air_factory_2: {
    name: "Level 2 air factory", role: "builds aircraft, the heavy ones too, twice as fast",
    cls: "building", level: 2, from: "air_factory", metal: 700, energy: 6000, work: 540, hp: 4800, radius: 38, height: 18, size: 5, vision: 160,
    build: { power: 24, range: 0, options: ["fighter", "bomber", "heavy_fighter", "heavy_bomber"] }, store: { metal: 100, energy: 100 },
  },
  forge: {
    name: "Forge", role: "builds the giants of level 3: Jotun, Fenrir and Eir",
    cls: "building", level: 3, metal: 1600, energy: 12000, work: 1100, hp: 5500, radius: 54, height: 40, size: 7, vision: 170,
    build: { power: 30, range: 0, options: ["jotun", "fenrir", "eir"] },
  },
  laser_tower: {
    name: "Laser tower", role: "cheap ground defence, stops raiders",
    cls: "building", metal: 110, energy: 800, work: 95, hp: 1500, radius: 14, height: 26, size: 2, vision: 210,
    weapon: { kind: "laser", range: 170, damage: 45, reload: 0.6, speed: 0, splash: 0, hits: "ground" },
  },
  aa_tower: {
    name: "Missile tower", role: "anti-air defence",
    cls: "building", metal: 120, energy: 900, work: 95, hp: 900, radius: 14, height: 20, size: 2, vision: 210,
    weapon: { kind: "missile", range: 300, damage: 62, reload: 0.85, speed: 380, splash: 24, hits: "air" },
  },
  bastion: {
    name: "Bastion", role: "heavy cannon that stops tank pushes, outranged by artillery",
    cls: "building", level: 2, metal: 480, energy: 4500, work: 380, hp: 3600, radius: 22, height: 26, size: 3, vision: 220,
    weapon: { kind: "shell", range: 280, damage: 270, reload: 2.1, speed: 300, splash: 24, hits: "ground" },
    grows: { to: "gungnir", power: 10 },
  },
  // with the bastion it costs 1100 metal. It sees 260: what is further away has to be shown to it, by a radar or by units
  gungnir: {
    name: "Gungnir", role: "long gun that hits artillery while no other tower can reach it. Needs a radar or a spotter to shoot further than it sees, and cannot hit close targets",
    cls: "building", level: 2, from: "bastion", metal: 620, energy: 6000, work: 500, hp: 4200, radius: 22, height: 30, size: 3, vision: 260,
    weapon: { kind: "arty", range: 430, minRange: 110, damage: 420, reload: 4.2, speed: 190, splash: 46, hits: "ground" },
  },
  // it reaches no further than a bastion, so that artillery is an answer to it: at 310 a group of 15 Mjolnirs, which come 20 to 40 nearer than they have to, died to its first shot. 25 mostly still do, without tanks in front. What it does to a building is a third, or an Eir could walk up to a base and take it with one
  muspel: {
    name: "Muspel", role: "giant gun against giants and crowds: one shot clears a wide circle. Outranged by artillery, and weak against buildings",
    cls: "building", level: 3, metal: 3600, energy: 36000, work: 2880, hp: 16000, radius: 38, height: 44, size: 5, vision: 300,
    weapon: { kind: "shell", range: 280, damage: 1000, toUnits: 3000, reload: 5, speed: 300, splash: 80, hits: "ground" },
  },
};

export const DEFS = Object.fromEntries(
  Object.entries(spec).map(([id, s]) => [
    id,
    { level: 1, height: 10, speed: 0, turn: 3, vision: 150, radar: 0, size: 0, ...s, id: id as DefId } satisfies UnitDef,
  ]),
) as Record<DefId, UnitDef>;

export const DEF_IDS = Object.keys(DEFS) as DefId[];

/** "a mex_2", "an air_factory_2" */
export const oneOf = (id: DefId): string => `${/^[aeiou]/.test(id) ? "an" : "a"} ${id}`;
/** "a commander_2, an engineer_2 or an eir" */
export const anyOf = (ids: DefId[]): string => ids.map(oneOf).join(", ").replace(/, ([^,]*)$/, " or $1");

/** All the metal that has gone into one: an upgraded building has been paid for twice. */
export const worth = (d: UnitDef): number => d.metal + (d.from ? worth(DEFS[d.from]) : 0);

/** Whether something is `id`, or has been upgraded from it. */
export const wasOnce = (d: UnitDef, id: DefId): boolean => d.id === id || (!!d.from && wasOnce(DEFS[d.from], id));

/** The one a side must not lose, upgraded or not. */
export const isCommander = (d: UnitDef): boolean => wasOnce(d, "commander");
/** Any builder but the commander. */
export const isEngineer = (d: UnitDef): boolean => !!d.build && d.cls === "ground" && !isCommander(d);
/** Whether it goes where the army goes: whatever can walk or fly, but for builders. An Eir does, because it is there for the giants. */
export const marches = (d: UnitDef): boolean => d.cls !== "building" && (!d.build || !!d.mends);
/** Whether something that moves can start this building. Any builder can help with one that has begun. */
export const starts = (d: UnitDef, id: DefId): boolean => d.cls !== "building" && !!d.build?.options.includes(id);

/** All that goes through a queue: what a building makes, and what something can be upgraded to. */
export const offers = (d: UnitDef): DefId[] => (d.grows ? [d.grows.to] : d.cls === "building" ? d.build?.options ?? [] : []);

/** Overcharge: the commander's manual one-shot weapon. */
export const OVERCHARGE = { energy: 500, damage: 1800, splash: 22, range: 135, cooldown: 5 };

export const UNIT_CAP = 400;
export const WRECK_SHARE = 0.45;
