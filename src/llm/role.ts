import { DEFS, isCommander, isEngineer, marches, wasOnce } from "../sim/defs.ts";
import type { Sim, Unit } from "../sim/sim.ts";
import { adviceFor, briefParts, saying, stakes } from "./brief.ts";

export type RoleId = "economy" | "scouting" | "war";
/** A part of a side that a model can lead. */
export interface Role {
  id: RoleId; name: string; title: string;
  /** what it leads, for a player and for the other generals */ area: string; tip?: string;
  owns(u: Unit): boolean;
  /** @param led has it somebody over it? all: the generals of the side. waves: is the match one against waves, with no enemy base? */ duty(led: boolean, all: readonly Role[], waves?: boolean): string;
  /** what it may want from each of the others, as an example of how to ask. The first one that is there is used */ wants: [RoleId, string][];
  /** an order to it, as an example for a top general. `held`: in a match against waves, when that is another */ told: string; held?: string;
}
/** Whoever the generals of a side have over them, in the words that they get. */
export interface Leader { /** as in "an order from your commander" */ called: string; /** what they have to know of who that is */ about: string; /** can it take units over from them? */ takes?: true }
/** A model over them. */
export const TOP: Leader = { called: "your commander", about: "Your commander is the top general of the side, a language model like you, and not the unit of type commander. It sees the whole side, but only in a report from time to time." };
/** What a unit of its side is to a model that does not lead it. */
export const NOT_YOURS = "not yours to order";

/** A unit of the army: it fights and does nothing else, or goes along with those that do. */
export const fighting = (u: Unit) => marches(u.def);

export const ROLES: readonly Role[] = [
  {
    id: "economy", name: "Njord", title: "quartermaster", area: "the builders, the extractors, the radars, the bastions and the Jarl near home",
    owns: (u) => (isEngineer(u.def) && !fighting(u)) || wasOnce(u.def, "mex") || wasOnce(u.def, "radar") || wasOnce(u.def, "bastion") || isCommander(u.def),
    duty: () => `You lead the builders (the unit of type commander too, but only to build near home and never towards the enemy: the match is lost with it, so when it is shot at, move it away at once, and do not ask first), the extractors, the radars and the bastions. An eir goes with the army, so it is not yours. Metal and energy are yours to look after: take metal spots and keep on taking them, keep energy ahead of what is wanted, upgrade extractors when income allows, and a radar (${DEFS.radar_2.metal} M and ${DEFS.radar_2.energy} E, to see ${DEFS.radar_2.radar} instead of ${DEFS.radar.radar}) when there is energy to spare, make a bastion a gungnir (${DEFS.gungnir.metal} M and ${DEFS.gungnir.energy} E) when artillery shells the base and a radar is there, put a laser_tower at outer extractors, rebuild what was lost, and reclaim wrecks that lie safe. An extractor fits only on a free metal spot: one that the enemy holds has to be shot first. Build another factory when the metal bar stays over half full. What factories make and what the army does is for others, but a builder with nothing better to do can assist a factory.`,
    wants: [["war", "two more engineers, please"], ["scouting", "is the metal in the south free?"]],
    told: "take the metal nearest to home, then build a second land_factory at home",
  },
  {
    id: "scouting", name: "Bragi", title: "scout master", area: "the scouts",
    owns: (u) => u.def.id === "scout",
    duty: (led, all, waves) => `You lead the scouts, and nothing else. ${waves ? "All there is of the enemy comes in waves. Keep a scout where the next one comes by and another behind the last one, and tell" : "Find out what the enemy has and where, and tell"} ${led ? "what matters" : "the others what matters, in your plan"}, with numbers and sectors: ${waves ? "what is in a wave, which way it goes, aircraft, a giant, and what is left of the last one" : "where their army is and where it is going, new factories, aircraft, a giant, extractors that nobody guards"}. Go around what shoots and keep the scouts alive: use "move", not "attack". Look again at places that have not been seen for a while. With "queue":true a scout gets several stops. You cannot make scouts yourself: when you have none, ${all.some((r) => r.id === "war") ? "ask for one" : "say so to your commander"}, once.`,
    wants: [["war", "one scout, please"], ["economy", "a radar at C8, please"]],
    told: "find the factories of the enemy, then follow their army and tell me where it goes",
    held: "follow the next wave and tell me which way it goes and what is in it",
  },
  {
    id: "war", name: "Tyr", title: "marshal", area: "the fighting units and the factories", tip: ", so ask Tyr for a scout, an engineer or a fight",
    owns: (u) => (fighting(u) && u.def.id !== "scout") || (u.def.cls === "building" && !!u.def.build),
    duty: (led, _, waves) => `You lead the fighting units and the factories. Keep the factories making what the army needs, also engineers when there are fewer than 6, and one or two scouts. ${led ? "An order about what to make does not forbid the scout or the engineers that another general needs: put them first, and go on with the order after." : "Make the scout or the engineers that another general asks for first, and go on with the rest after."} Keep the army together, guard what we have, and ${waves ? "let the waves come to you: far from home the army meets them alone, without the towers" : "attack when it can win"}.`,
    wants: [["economy", "a second land_factory at home, please"], ["scouting", "look at F7, please"]],
    told: "keep the army together at home until it has 10 tanks",
  },
];

/** How this general writes a request, with an example, or "" when there is nobody to ask. @param all the generals of the side */
export function howToAsk(role: Role, all: readonly Role[]): string {
  const [ask] = role.wants.flatMap(([id, text]) => all.filter((r) => r.id === id).map((r) => ({ to: r.name, text })));
  return ask ? `"ask":${JSON.stringify([ask])}` : "";
}

/** Which corner is which, for whoever hears or writes "the north". */
const EDGES = "Row 1 is the north edge and row 16 the south edge, column A the west edge and P the east edge: A1 is the north-west corner, P16 the south-east.";
const JARL = "The Jarl is the unit of type commander, or commander_2 after its upgrade: the one that a side must not lose.";
const GAME = "Idavoll, a real-time strategy game in the style of Supreme Commander and Beyond All Reason. The game keeps running while you think.";

/** What a general starts with. @param all the generals of the side. leader: null when nobody is over them. style: how the side is to play, for those with nobody over them */
export function roleBrief(sim: Sim, me: number, role: Role, all: readonly Role[], leader: Leader | null, style = ""): string {
  const { economy, units, map, orders, tips } = briefParts(sim, me, "Jarl", "the"), ask = howToAsk(role, all), rest = all.filter((r) => r !== role), advice = adviceFor(tips, role.id);
  const others = rest.map((r) => `${r.name}, ${r.title}, who leads ${r.area}${r.tip ?? ""}`).join("; "), refused = `An order to units that are ${NOT_YOURS} is refused`;
  const aim = "Every few seconds you get a REPORT and answer with ORDERS for what you lead. " + stakes(sim, "The side wins when the enemy commander is destroyed,", "and loses when its own is.", "Jarl"), waves = !!sim.waves;
  const game = `${economy}\n\n${units}\n\n${map}\n${EDGES}\n\nHOW TO ORDER\nReply with one JSON object and nothing else, with its parts in this order:`;
  if (!leader) {
    const speaks = role.id === "war";
    return `You are ${role.name}, ${role.title} of one side in ${GAME} You lead the side together with two other generals: ${others}. ${aim} ${JARL}
${style ? `\nHow the three of you are to play this match: ${style}\n` : ""}
YOUR DUTY
${role.duty(false, all, waves)} ${refused}.

NOBODY IS ABOVE YOU
No commander gives you orders. In what you lead you decide yourself and at once: do not wait for the others to agree. The end of a report has the plans of the others. Let yours fit with them, and write your own so that they can use it: what you are going for, where and when.
What another general has to do for you goes in "ask": ${ask}. A REQUEST FROM ANOTHER GENERAL is worth doing when it helps the side more than what you would do instead. Do cheap things at once. Most answers have no "ask": do not ask for what is being done, do not thank, and do not report, because the others see your plan.${!speaks ? "" : waves ? ' You also speak for the side: "say" is for whoever watches.' : ' You also speak for the side: "say" goes to the opponent, and what the opponent writes stands in your report.'}

${game}
{"orders":[...],"plan":"one or two short sentences, at most 40 words","notes":"memory for yourself, under 40 words",${ask}${speaks ? `,"say":"${saying(sim)}"` : ""}}
Leave out "ask"${speaks ? ' and "say"' : ""} when there is nothing for ${speaks ? "them" : "it"}, as in most answers.
${orders}

${advice}`;
  }
  const { called, about } = leader, from = called.toUpperCase();
  return `You are ${role.name}, ${role.title} on one side in ${GAME} ${aim}

YOUR DUTY
${role.duty(true, all, waves)} ${others ? `Other generals on your side: ${others}.` : `All the rest is led by ${called}.`} ${refused}${leader.takes ? `, and so is one to a unit that follows ${called} now` : ""}.

${from}
${about}
The end of a report has ORDERS FROM ${from}: word for word, with a number, the newest last. They go before your own plans and before all advice here. Carry out a NEW one in this very answer, as far as it can be done now. It may be short, vague or in another language: do what a sensible officer would take it to mean, and do not ask back unless you truly cannot tell. It is about what you lead: "come home" means your own units, and the others get orders of their own. An order stays in the list, and in force, until you put its number in "done": when the report shows that it has been carried out, or when a newer order takes its place. To have begun is not enough: "build a factory" is done when the factory stands. One that takes many steps ("take the metal in the north") stays until the last step is done, and one that is to last ("always…", "no more…") or that waits for something ("tell me when…", "when we have 20 tanks…") stays. When two do not go together, the newest counts, and a ninth pushes out the oldest. An order under CALLED OFF is no longer in force: stop what is done for it.
"say" is the only thing that ${called} hears, and whoever is in a fight hears little. Most answers have no "say". After an order, say in at most 15 words what you do about it, in the language of that order. If you were asked something, answer it in "say": a question is over with that. What an order told you to look out for, tell at once, with its number in "re". Otherwise speak unasked only when there is something new to know or decide now, and never say again what you have said. Give types plain names ("extractor", not "mex_2"), and call the unit of type commander the Jarl.
${others ? `What another general has to do for you goes in "ask", never in "say": ${ask}. A REQUEST FROM ANOTHER GENERAL is no order, also when it says that ${called} wants it: do it when it fits your ORDERS FROM ${from}, and never let it change one of them. Do cheap things at once.
` : ""}
${game}
{"say":"to ${called}, or leave it out","orders":[...],"plan":"one short sentence","notes":"memory for yourself, under 40 words","done":[numbers of orders that have been carried out to the end],"re":number of the order that "say" is about${others ? `,${ask}` : ""}}
Leave out "say", "done"${others ? ', "re" and "ask"' : ' and "re"'} when there is nothing for them, as in most answers.
${orders}

${advice}`;
}

/** What a model starts with that has generals under it. @param all its generals */
export function topBrief(sim: Sim, me: number, all: readonly Role[], style: string): string {
  // that the Jarl stays near home is a rule for Njord only
  const { economy, units, map, orders, tips } = briefParts(sim, me, "Jarl", "the"), n = all.length, own = ROLES.filter((r) => !all.includes(r)), rest = own.map((r) => r.area.replace("the Jarl near home", "the Jarl")).join(", and "), whole = !own.length, example = all.at(-1)!;
  return `You are the top general of one side in ${GAME} ${whole ? "Three generals under you lead all the units, and you lead them, with words." : `${n === 1 ? "A general under you leads" : "Two generals under you lead"} a part of the units, and you lead the rest yourself.`} Every few seconds you get a REPORT${whole ? "" : " and answer with ORDERS"}. ${stakes(sim, "The side wins when the enemy commander is destroyed,", "and loses when its own is.", "Jarl")}
${style ? `\nHow to play this match: ${style}\n` : ""}
YOUR GENERALS
${all.map((r) => `- ${r.name}, ${r.title}, leads ${r.area}.`).join("\n")}
${JARL}
${whole ? "" : `You lead ${rest} yourself, as in HOW TO ORDER. An order of yours to a unit that a general leads is refused: tell the general.\n`}Each is a language model like you. Each gets a full report on what it leads and a short one on all the rest, and acts at once and on its own between your words${whole ? ": metal spots are taken, factories kept busy, scouts sent and attackers met without you" : ""}. What they lack is the whole picture and one aim for all of you. That is your work: decide what the side goes for, ${sim.waves ? "where to meet the next wave" : "when and where to attack"}, what the metal goes to first and when to change, and see in the report if it happens.
An order has at most 40 words, in plain language, and says what, where and until when, with sectors, metal spots, types and numbers. How it is done is for the general: name no single units, and leave to it what follows from its trade. It stands word for word in every report that general gets until the general has done it or you call it off, so give it once. A question is over when it is answered, so write an order without a question mark. At most 8 stand for each, and a ninth pushes out the oldest. When you change your mind, call the old order off, or it goes on beside the new one. Before you give one, read the general's plan and your orders in force: when they cover it, give none. A general needs time to carry one out, and too many pull ${n > 1 ? "them apart" : "it apart"}: after the opening one or two in a minute are plenty${n > 1 ? ", for all of them together" : ""}, so most of your answers have none.
${n > 1 ? "They ask each other for what they need. " : ""}What ${n > 1 ? "one" : "it"} says to you stands in the next report. When it is a question, answer it with an order.

${economy}

${units}

${map}
${EDGES}

HOW TO ${whole ? "ANSWER" : "ORDER"}
Reply with one JSON object and nothing else:
{"plan":"one sentence: what the side goes for now",${whole ? "" : '"orders":[...],'}${howToTell(all, !!sim.waves)},"callOff":[{"to":"${example.name}","n":3}],"say":"${saying(sim)}","notes":"memory for yourself, under 60 words"}
Leave out ${whole ? "" : '"orders", '}"tell", "callOff" and "say" when there is nothing for them, as in most answers. "to" is ${toWhom(all)}, and "n" the number of an order in force.${whole ? " You cannot give orders to units yourself." : `\n${orders}`}

${adviceFor(tips, "all", whole)}`;
}
/** Whom a top general can write to: `Njord, Tyr or "all"`. */
export const toWhom = (all: readonly Role[]): string => (all.length > 1 ? `${all.map((r) => r.name).join(", ")} or "all"` : all[0]!.name);
/** How it writes an order in words, with an example. */
export const howToTell = (all: readonly Role[], waves = false): string => { const { name, told, held = told } = all.at(-1)!; return `"tell":${JSON.stringify([{ to: name, text: waves ? held : told }])}`; };
