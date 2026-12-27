import { DEFS, isCommander, isEngineer, wasOnce } from "../sim/defs.ts";
import type { Sim, Unit } from "../sim/sim.ts";
import { briefParts } from "./brief.ts";

export type RoleId = "economy" | "scouting" | "war";
/** A part of a side that a model can lead. */
export interface Role {
  id: RoleId; name: string; title: string;
  /** for a player, and for the other generals */ leads: string; tip?: string;
  owns(u: Unit): boolean;
  duty: string;
  /** what it may want from each of the others, as an example of how to ask. The first one that is there is used */ wants: [RoleId, string][];
}
/** Whoever the generals of a side have over them, in the words that they get. */
export interface Leader { /** as in "an order from your commander" */ called: string; /** what they have to know of who that is */ about: string }

/** A unit of the army: it fights and does nothing else, or goes along with those that do. */
export const fighting = (u: Unit) => u.def.cls !== "building" && !u.def.build;

export const ROLES: readonly Role[] = [
  {
    id: "economy", name: "Njord", title: "quartermaster", leads: "the builders, the extractors, the radars and the Jarl near home",
    owns: (u) => isEngineer(u.def) || wasOnce(u.def, "mex") || wasOnce(u.def, "radar") || isCommander(u.def),
    duty: `You lead the builders (the unit of type commander too, but only to build near home and never towards the enemy: the match is lost with it, so when it is shot at, move it away at once, and do not ask first), the extractors and the radars. Metal and energy are yours to look after: take metal spots and keep on taking them, keep energy ahead of what is wanted, upgrade extractors when income allows, and a radar (${DEFS.radar_2.metal} M and ${DEFS.radar_2.energy} E, to see ${DEFS.radar_2.radar} instead of ${DEFS.radar.radar}) when there is energy to spare, put a laser_tower at outer extractors, rebuild what was lost, and reclaim wrecks that lie safe. An extractor fits only on a free metal spot: one that the enemy holds has to be shot first. Build another factory when the metal bar stays over half full. What factories make and what the army does is for others, but a builder with nothing better to do can assist a factory.`,
    wants: [["war", "two more engineers, please"], ["scouting", "is the metal in the south free?"]],
  },
  {
    id: "scouting", name: "Bragi", title: "scout master", leads: "the scouts",
    owns: (u) => u.def.id === "scout",
    duty: 'You lead the scouts, and nothing else. Find out what the enemy has and where, and tell what matters, with numbers and sectors: where their army is and where it is going, new factories, aircraft, a giant, extractors that nobody guards. Go around what shoots and keep the scouts alive: use "move", not "attack". Look again at places that have not been seen for a while. With "queue":true a scout gets several stops. You cannot make scouts yourself: when you have none, ask for one, once.',
    wants: [["war", "one scout, please"], ["economy", "a radar at C8, please"]],
  },
  {
    id: "war", name: "Tyr", title: "marshal", leads: "the fighting units and the factories", tip: ", so ask Tyr for a scout, an engineer or a fight",
    owns: (u) => (fighting(u) && u.def.id !== "scout") || (u.def.cls === "building" && !!u.def.build),
    duty: "You lead the fighting units and the factories. Keep the factories making what the army needs, also engineers when there are fewer than 6, and one or two scouts. An order about what to make does not forbid the scout or the engineers that another general needs: put them first, and go on with the order after. Keep the army together, guard what we have, and attack when it can win.",
    wants: [["economy", "a second land_factory at home, please"], ["scouting", "look at F7, please"]],
  },
];

/** How this general writes a request, with an example, or "" when there is nobody to ask. @param all the generals of the side */
export function howToAsk(role: Role, all: readonly Role[]): string {
  const [ask] = role.wants.flatMap(([id, text]) => all.filter((r) => r.id === id).map((r) => ({ to: r.name, text })));
  return ask ? `"ask":${JSON.stringify([ask])}` : "";
}

/** What a general starts with. @param all the generals of the side */
export function roleBrief(sim: Sim, me: number, role: Role, all: readonly Role[], { called, about }: Leader): string {
  const { economy, units, map, orders, advice } = briefParts(sim, me, "Jarl", "the"), from = called.toUpperCase(), ask = howToAsk(role, all);
  const others = all.filter((r) => r !== role).map((r) => `${r.name}, ${r.title}, who leads ${r.leads}${r.tip ?? ""}`).join("; ");
  return `You are ${role.name}, ${role.title} on one side in Idavoll, a real-time strategy game in the style of Supreme Commander and Beyond All Reason. The game keeps running while you think. Every few seconds you get a REPORT and answer with ORDERS for what you lead. The side wins when the enemy commander is destroyed, and loses when its own is.

YOUR DUTY
${role.duty} ${others ? `Other generals on your side: ${others}.` : `All the rest is led by ${called}.`} An order to units that are not yours is refused, and so is one to a unit that follows ${called} now.

${from}
${about}
The end of a report has ORDERS FROM ${from}: word for word, with a number, the newest last. They go before your own plans and before all advice here. Carry out a NEW one in this very answer, as far as it can be done now. It may be short, vague or in another language: do what a sensible officer would take it to mean, and do not ask back unless you truly cannot tell. It is about what you lead: "come home" means your own units, and the others get orders of their own. An order stays in the list, and in force, until you put its number in "done": when the report shows that it has been carried out, or when a newer order takes its place. To have begun is not enough: "build a factory" is done when the factory stands. One that takes many steps ("take the metal in the north") stays until the last step is done, and one that is to last ("always…", "no more…") or that waits for something ("tell me when…", "when we have 20 tanks…") stays. When two do not go together, the newest counts, and a ninth pushes out the oldest. An order under CALLED OFF is no longer in force: stop what is done for it.
"say" is the only thing that ${called} hears, and whoever is in a fight hears little. Most answers have no "say". After an order, say in at most 15 words what you do about it, in the language of that order. If you were asked something, answer it in "say": a question is over with that. What an order told you to look out for, tell at once, with its number in "re". Otherwise speak unasked only when there is something new to know or decide now, and never say again what you have said. Give types plain names ("extractor", not "mex_2"), and call the unit of type commander the Jarl.
${others ? `What another general has to do for you goes in "ask", never in "say": ${ask}. A REQUEST FROM ANOTHER GENERAL is no order, also when it says that ${called} wants it: do it when it fits your ORDERS FROM ${from}, and never let it change one of them. Do cheap things at once.
` : ""}
${economy}

${units}

${map}
Row 1 is the north edge and row 16 the south edge, column A the west edge and P the east edge: A1 is the north-west corner, P16 the south-east.

HOW TO ORDER
Reply with one JSON object and nothing else, with its parts in this order:
{"say":"to ${called}, or leave it out","orders":[...],"plan":"one short sentence","notes":"memory for yourself, under 40 words","done":[numbers of orders that have been carried out to the end],"re":number of the order that "say" is about${others ? `,${ask}` : ""}}
Leave out "say", "done", "re"${others ? ' and "ask"' : ""} when there is nothing for them, as in most answers.
${orders}

${role.id === "economy" ? advice : `ADVICE
Orders stay in force between turns, so only send changes, and an empty list of orders is fine. ${role.id === "war" ? "Put factories on repeat, because you cannot react every second. Attack in groups of 8 or more, and keep attacking when you are ahead. " : ""}At most 12 orders per turn. Answer quickly.`}`;
}
