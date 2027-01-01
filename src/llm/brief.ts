import { BIG } from "../ai/skirmish.ts";
import { DEFS, DEF_IDS, LANDS, OUTSETS, OVERCHARGE, STRUCTURES, anyOf, oneOf, type DefId } from "../sim/defs.ts";
import type { Sim } from "../sim/sim.ts";
import { RULES } from "../sim/waves.ts";
import { LETTERS, sectorOf, sectorSide } from "./places.ts";
import type { RoleId } from "./role.ts";

/** One piece of advice. `orders`: it is of use only to a model that gives orders to units. By role: what a general gets of it, in the same words or in others. None: it is about what somebody else leads. */
type Tip = { all: string; orders?: true } & Partial<Record<RoleId, string | true>>;
const MAY_REST = "Orders stay in force between turns, so only send changes, and an empty list of orders is fine.";
/** The advice for a general, or for "all": a model with a whole side. `mute`: one that gives no orders to units. */
export const adviceFor = (tips: Tip[], who: RoleId | "all", mute = false): string => `ADVICE\n${tips.flatMap((t) => { const v = mute && t.orders ? undefined : t[who]; return v === undefined ? [] : [v === true ? t.all : v]; }).join(" ")}`;

/** How the match ends, or in one against waves what it is about. @param win, lose what whoever is told this has to do, and must not let happen. jarl: as in `briefParts` */
export function stakes(sim: Sim, win: string, lose: string, jarl = "commander"): string {
  const { waves } = sim, minutes = (ticks: number) => (ticks === 600 ? "minute" : `${ticks / 600} minutes`);
  if (!waves) return `${win} ${lose}`;
  return `This match is about holding out. There is no enemy base and no enemy commander, so an attack wins nothing. Waves of enemies come in from ${gates(sim)}: the first after ${minutes(RULES.first)}, and then one every ${minutes(RULES.every)}, also when the last one is not beaten. Each is worth more metal than the one before. Waves 5, 15, 25 and so on bring aircraft as well, and from number 10 on all the others bring giants. The match is over when the ${jarl} falls, and what counts is how many waves the side has held by then: one is held when the next comes. Each report says what the next one brings.`;
}
const sectors = (sim: Sim, all: { x: number; z: number }[]): string => { const at = all.map((d) => sectorOf(d.x, d.z, sim.map.size)); return at.length > 1 ? `${at.slice(0, -1).join(", ")} and ${at.at(-1)}` : at[0]!; };
/** The sectors that waves come from. */
export const gates = (sim: Sim): string => sectors(sim, sim.waves!.doors);
/** What is around a base on a land made for waves, and where one gets in. */
const passes = (sim: Sim): string => { const { passes: all, land } = sim.map; return all.length ? `. The base lies behind ${LANDS[land].behind}, and the only way${all.length > 1 ? "s" : ""} in on foot ${all.length > 1 ? "are" : "is"} at ${sectors(sim, all)}. Towers behind ${all.length > 1 ? "those" : "that"} meet all but the aircraft` : ""; };
/** What "say" is for. Nobody plays against a side that holds out. */
export const saying = (sim: Sim): string => (sim.waves ? "optional short remark for whoever watches" : "optional short taunt or reply to the opponent");

/** What any model that gives orders has to know of the game, whatever it leads. It stays the same for the whole match.
 * @param jarl, your what the unit of type commander is called, and the word before it: "your commander" of a general is whoever leads it */
export function briefParts(sim: Sim, me: number, jarl = "commander", your = "your"): Record<"economy" | "units" | "map" | "orders", string> & { tips: Tip[] } {
  const units = DEF_IDS.filter((id) => sim.waves || !DEFS[id].horde).map((id) => {
    const d = DEFS[id], w = d.weapon;
    const bits = [`${d.metal}M ${d.energy}E`, `hp ${d.hp}`];
    if (d.speed) bits.push(`speed ${d.speed}`);
    if (w) bits.push(`range ${w.range}${w.minRange ? ` (min ${w.minRange})` : ""}`, `dps ${Math.round(w.damage / w.reload)} vs ${w.hits}${w.toUnits ? `, but ${w.toUnits < w.damage ? "only " : ""}${Math.round(w.toUnits / w.reload)} vs units and commanders` : ""}`);
    if (sim.waves && (d.horde || d.cls === "air")) bits.push("leaves no wreck");
    return `- ${id}: ${d.role}. ${d.from ? `Upgrade of ${d.from}, at this price. ` : ""}${bits.join(", ")}`;
  }).join("\n");
  const factories = DEF_IDS.filter((id) => DEFS[id].cls === "building" && DEFS[id].build).map((id) => `${id} makes: ${DEFS[id].build!.options.filter((o) => !DEFS[o].from).join(", ")}.`).join(" ");
  const builders = DEF_IDS.filter((id) => DEFS[id].cls !== "building" && DEFS[id].build), can = (id: DefId) => DEFS[id].build!.options, shared = can(builders[0]!).filter((o) => builders.every((id) => can(id).includes(o)));
  // what not every builder can start, by who can
  const few = new Map<string, DefId[]>();
  for (const o of STRUCTURES) if (!shared.includes(o)) { const who = anyOf(builders.filter((id) => can(id).includes(o))); few.set(who, [...(few.get(who) ?? []), o]); }
  const alone = [...few].map(([who, what]) => ` Only ${who} can start: ${what.join(", ")}.`).join("") + (few.size ? " Any builder can assist one that has begun." : "");
  const faster = +(DEFS.engineer_2.build!.power / DEFS.engineer.build!.power).toFixed(1);
  const upgrades = DEF_IDS.flatMap((id) => (DEFS[id].from ? [`A finished ${DEFS[id].from} becomes ${oneOf(id)} with {"do":"produce","who":"#31","what":"${id}"}.`] : [])).join(" ");

  // energy for each metal, and what a level 2 air factory takes per second, both on average over what is made
  const made = (id: DefId) => DEFS[id].build!.options.map((o) => DEFS[o]).filter((o) => !o.from), avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const perMetal = (id: DefId) => Math.round(avg(made(id).map((o) => o.energy / o.metal))), takes = (k: "metal" | "energy") => Math.round((avg(made("air_factory_2").map((o) => o[k] / o.work)) * DEFS.air_factory_2.build!.power) / 10) * 10;
  const up = DEFS.land_factory_2, wing = DEFS.air_factory_2, deep = DEFS.mex_2, plant = DEFS.fusion, rows: string[] = [];
  // of the cells of a sector so many make it water, cliff or broken ground
  const { size } = sim.map, n = size.cols / 16, many = (n * n * 26) / 64;
  for (let r = 0; r < 16; r++) {
    let s = String(r + 1).padStart(2) + " ";
    for (let c = 0; c < 16; c++) {
      let wet = 0, cliff = 0;
      for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { const i = (r * n + z) * size.cols + c * n + x; if (sim.map.water[i]) wet++; else if (sim.map.blocked[i]) cliff++; }
      s += wet > many ? "~" : cliff > many ? "^" : wet + cliff > many ? "x" : ".";
    }
    rows.push(s);
  }
  const both = sim.waves ? "The side begins" : "Both sides begin", their = sim.waves ? "the" : "their", { mex, solar, factory } = OUTSETS[sim.outset], one = your === "the" ? `the ${jarl}` : jarl, opening = factory ? `${both} with ${mex} mex, ${solar} solar and a land_factory_2, finished; some of the mex are far from home. Opening that follows from that: ${one} builds radar and 4 solar, then assists the land_factory_2, which takes more energy than you have without them; the first engineers build mex on more metal spots` : mex ? `${both} with ${mex} mex and ${solar} solar, finished, near ${their} ${jarl}. Opening that follows from that: ${one} builds land_factory, then more solar` : `Opening that works: ${one} builds 3 mex near home, 2 solar, land_factory, more solar`;
  const army = factory ? "heavy_tank and tank, with a few raiders" : "raiders and tanks";
  const home = sim.map.starts[me]!, foe = sim.map.starts[1 - me]!;
  const spots = sim.map.spots
    .map((s) => ({ s, d: Math.hypot(s.x - home.x, s.z - home.z) }))
    .sort((a, b) => a.d - b.d)
    .map(({ s, d }) => `${s.id}@${sectorOf(s.x, s.z, size)}(${Math.round(d)})`)
    .join(" ");

  return {
    economy: `ECONOMY
Metal (M) and energy (E) flow in per second and are spent gradually while things are built. If either runs dry, ALL construction slows down together. Extractors (mex) on metal spots are the main metal income and solars the first energy source. As a rule of thumb each 1 M/s you spend needs ${perMetal("land_factory_2")} E/s, but on aircraft ${perMetal("air_factory_2")} E/s: an air_factory_2 at work takes about ${takes("metal")} M/s and ${takes("energy")} E/s. Storage is limited, so do not float: a full bar means you should build more factories, units or engineers.`,
    units: `UNITS AND STRUCTURES (cost, stats)
${units}
Builders (${builders.join(", ")}) can build: ${shared.join(", ")}.${alone} An engineer_2 builds ${faster} times as fast as an engineer.
${factories}
${upgrades} An upgrade goes through the queue. A factory makes nothing while its upgrade runs, but an extractor goes on mining, and several can be upgraded with one order that names them all, by id or by metal spot. The line EXTRACTORS in the report has both. A radar goes on scanning during its upgrade; the line RADARS has the ids and sectors. A bastion goes on shooting, and the line BASTIONS has the same. The ${jarl} goes on with all it does during its own, and is mended to the same share of its new hit points as it had. Builders can assist; those who assist the ${jarl} help with what it is building, and with its upgrade while it builds nothing. An upgrade is taken once, also with repeat on, and keeps the queue. Cancelling it gives back what it has cost so far, but only as much as your storage has room for: usually most of the energy of an extractor's upgrade, and less than half of a factory's.
Raiders are cheap map control and kill undefended extractors. For the same metal, heavy_tank beats tank, and bastion beats heavy_tank. sniper behind tanks beats heavy_tank, but loses to an army of tanks only. Artillery outranges every tower but gungnir, but sees only half as far as it shoots: one mobile_radar in the same squad, or a radar nearby, lets it hit them from out of their reach, and without either it loses to them. A gungnir reaches artillery before that can shoot at the base, when a radar nearby or a unit shows it the target: it sees only ${DEFS.gungnir.vision} itself. It cannot hit what is close, so it needs other towers around it. Artillery needs tanks in front; together they beat an army of tanks only, but lose to heavy_tank in fights below about 8000 M a side. Aircraft ignore terrain. For the same metal, heavy_fighter beats fighter and lives longer over aa_tower, but still loses to aa_tower, flak and heavy_flak. Against bomber, also with fighter around them, an army needs heavy_flak: one for every 3 or 4 of their aircraft, and at least one. flak for the same metal does much worse. If they have ground units too, make the rest of the army heavy_tank: with tank, or tank and sniper, it mostly loses to that mix. heavy_flak cannot hit the ground, so make it once you have seen bombers. Only a land_factory_2 makes it: until you have one, make flak. Unless told to focus, heavy_bomber chooses buildings before units. 2 of them also break a level 1 factory in one run, but 4 aa_tower beside a bastion stop them. Against tanks, bomber does more for the same metal. For the same metal, one or two fenrir beat heavy_tank, but lose to laser_tower, and to sniper behind tanks or heavy_tank. One or two jotun beat all of those. bomber beats both giants. For the same metal, muspel beats any army on the ground, the giants too, but one jotun beats one muspel. It loses to bomber and heavy_bomber, and to tank and artillery with a mobile_radar: keep aa_tower and a gungnir beside it. Units fire on their own at anything in range.`,
    map: `MAP ${16}x${16} sectors, ${sectorSide(size)} units each, columns ${LETTERS[0]}-${LETTERS[15]} west to east, rows 1-16 north to south.
   ${LETTERS}
${rows.join("\n")}
(. open, ~ water, ^ cliffs, x broken ground. Ground units cannot cross water or cliffs; pathfinding is automatic.)
Your base: ${sectorOf(home.x, home.z, size)}. ${sim.waves ? `There is no enemy base. Waves come in from ${gates(sim)}${passes(sim)}` : `Enemy base starts at: ${sectorOf(foe.x, foe.z, size)}`}.
Metal spots, nearest first, with distance from your base: ${spots}`,
    orders: `Each order: {"do":KIND,"who":...,"what":...,"where":...,"count":N,"type":...,"queue":true}. Leave out fields you do not need.
Places ("where"): a sector "F7", a metal spot "m12", a unit or building "#31", or "home". M7 is a sector, m7 a metal spot.
Who: ids "#5" or "#5,#8", a squad name, a builder type like "engineer_2" (all of that type), "idle" (idle builders, the ${jarl} too), "builders" (without the ${jarl}), or "army" (all squads and the reserve). An eir is in a squad, and in neither "idle" nor "builders": name it to have it build.
- build: who=builder, what=structure, where=place. {"do":"build","who":"#5","what":"mex","where":"m4"}. A free legal position near the place is chosen for you. Several orders for the same unit or squad in one reply are carried out one after the other. The first one replaces what it was doing, unless you add "queue":true.
- produce: who=factory id, what=unit or upgrade, count. For the upgrade of extractors, who="#5,m17" (ids and metal spots) or "all". For radars and bastions, who="#5,#8" or "all", or where="F7" for one in that sector. For the ${jarl}, its own id. Without who, count is how many take an upgrade, nearest home first. cancel: the same fields as produce. repeat: who=factory id, what="on" or "off" (keeps cycling the queue).
- rally: who=factory id or "all", where. New combat units join the squad "reserve".
- squad: move units between squads. who=source squad or ids, what=target squad name, optional count and type. {"do":"squad","who":"reserve","what":"alpha","type":"raider","count":6}
- attack: who=squad, where. Moves there and fights everything on the way. move: goes there without stopping to fight (use it to retreat). patrol: who, where. Goes to and fro; a builder on patrol repairs and reclaims what it passes.
- focus: who=squad, what="#id" of an enemy in sight, or of one under KNOWN ENEMY STRUCTURES, also out of sight. It fails if that is gone. overcharge: what="#id": ${your} ${jarl} fires its ${OVERCHARGE.damage}-damage shot, range ${OVERCHARGE.range}, costs ${OVERCHARGE.energy} E.
- assist: who=builder, what="#id" of a building, factory or unit to help build or repair. reclaim: who=builder, where=place with wrecks (gives metal). stop: who.
- hold: who=armed_engineer, where=middle of the area. {"do":"hold","who":"#40","where":"m9"}. Until it gets another order it keeps a mex on every metal spot within ${DEFS.armed_engineer.holds} units: builds, repairs, rebuilds, and shoots down enemy mex to take the spot. It leaves spots alone that a known enemy tower covers. With "queue":true it goes round several areas.`,
    tips: [
      { all: "Orders stay in force between turns, so only send changes.", orders: true, economy: true, scouting: MAY_REST, war: MAY_REST },
      { all: "Queue 2-4 builds per builder and put factories on repeat, because you cannot react every second.", orders: true, economy: "Queue 2-4 builds per builder, because you cannot react every second.", war: "Put factories on repeat, because you cannot react every second." },
      { all: "Never leave builders idle or factories empty.", orders: true, economy: "Never leave builders idle.", war: "Never leave factories empty." },
      { all: `${opening}; factory makes 2-3 engineers, then ${army}.`, economy: `${opening}.`, war: `${factory ? `${both} with a finished land_factory_2. It` : "The first factory"} makes 2-3 engineers, then ${army}.` },
      sim.waves ? { all: "Send engineers to take more metal spots, the nearest first.", economy: true } : { all: "Send engineers to take metal spots away from the enemy.", economy: true },
      { all: `In test matches between scripts, upgrading a land_factory paid when it began at an income of about 28 M/s with some army standing; it costs ${up.metal} M and stops that factory for ${up.work / DEFS.land_factory.build!.power} seconds, less if assisted. Upgrading an air_factory decided nothing, and lost matches when little was in store: wait for 40 M/s, with a fifth of your metal and two fifths of your energy storage full. It costs ${wing.metal} M and ${wing.energy} E and stops that factory for ${wing.work / DEFS.air_factory.build!.power} seconds, less if assisted.`, war: true },
      { all: `One engineer_2 is enough for bastions, a fusion and a forge. Unless you want bastions sooner, it is of little use before about ${BIG.sindre} M/s.`, economy: true, war: true },
      { all: `A fusion costs ${plant.metal} M and ${plant.energy} E, and gives as much as ${Math.floor(plant.makes!.energy / DEFS.solar.makes!.energy)} solars. A fusion and then a forge cost no matches when each was begun above ${BIG.income} M/s with ${BIG.metal} M in store, or above ${BIG.flow} M/s whatever was in store. Begun with little in store, or with the forge first, they did.`, economy: true },
      { all: `One jotun takes ${DEFS.jotun.energy} E, one fenrir ${DEFS.fenrir.energy} E.`, war: true },
      { all: "An eir in the squad of your giants walks behind them when they attack and mends all near it by itself, the giants first, also under fire. In a few test matches against waves, one eir with 2 to 4 jotun was worth its price, and a second one, or one with fenrir, was not. Without giants it loses.", war: true },
      { all: `Upgrading extractors paid from an income of about 25 M/s, one at a time and the one nearest home first, with no armed enemy near it; four at a time was no better. An extractor upgrade costs ${deep.metal} M and earns it back in about ${Math.round(deep.metal / (deep.makes!.metal - DEFS.mex.makes!.metal))} seconds.`, economy: true },
      { all: "An armed_engineer on hold saves you orders in an area where raiders keep killing your mex.", economy: true },
      { all: `Keep the ${jarl} near home.`, economy: true },
      sim.waves ? { all: "Build a radar at home to see a wave come, keep the army at home among towers, and have anti-air up before a wave with aircraft.", economy: "Build a radar at home to see a wave come, and towers where it comes in, with aa_tower before a wave with aircraft.", war: "Keep the army at home among the towers, and have anti-air in it before a wave with aircraft." } : { all: "Scout or build a radar before you commit an army, attack in groups of 8 or more, and keep attacking when you are ahead.", war: "Know what is there before you commit an army, attack in groups of 8 or more, and keep attacking when you are ahead." },
      { all: "At most 12 orders per turn. Answer quickly.", orders: true, economy: true, scouting: true, war: true },
    ],
  };
}

/** The part of the prompt of a model with a whole side that stays the same for the whole match: rules, unit table, map. */
export function buildBrief(sim: Sim, me: number, style: string): string {
  const { economy, units, map, orders, tips } = briefParts(sim, me);
  return `You command one side in Idavoll, a real-time strategy game in the style of Supreme Commander and Beyond All Reason. The game keeps running while you think. Every few seconds you get a REPORT and answer with ORDERS. ${stakes(sim, "Destroy the enemy commander to win.", "If your commander dies you lose.")}
${style ? `\nHow to play this match: ${style}\n` : ""}
${economy}

${units}

${map}

HOW TO ORDER
Reply with one JSON object and nothing else:
{"plan":"one sentence","notes":"memory for yourself, under 60 words","say":"${saying(sim)}","orders":[...]}
${orders}

${adviceFor(tips, "all")}`;
}
