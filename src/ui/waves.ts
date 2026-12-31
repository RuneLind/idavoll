/** What the page says of a match in which one side holds its base against waves, and how many you have held at most. */
import { mapTag } from "../record/log.ts";
import { DEFS, OPEN, isLand, isOutset, type DefId, type LandName, type OutsetName, type SizeName } from "../sim/defs.ts";
import type { Sim } from "../sim/sim.ts";
import { isWays, special, type Ways } from "../sim/waves.ts";
import { $, mmss } from "./hud.ts";
import { whose } from "./names.ts";
import { load, save } from "./saved.ts";
import type { Side } from "./sides.ts";

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "1 wave", "9 waves" */
export const waves = (n: number): string => many(n, "wave");
/** "6 Valkyries, 3 Hugins" */
export const counted = (some: readonly (readonly [DefId, number])[]): string => some.map(([id, n]) => many(n, DEFS[id].name)).join(", ");
/** The countdown to the next wave, and below it what that one brings. When the match is over: how many were held. */
export function ahead(sim: Sim): { when: string; what: string; soon: boolean } | null {
  const { waves: w } = sim;
  if (!w) return null;
  if (sim.over) return { when: `Held ${waves(w.held)}`, what: "", soon: false };
  const n = w.n + 1, left = Math.ceil((w.next - sim.tick) / 10), next = w.coming, kind = special(next);
  return { when: `Wave ${n} in ${mmss(left)}`, what: `${kind ? `With ${kind}: ` : ""}${counted(next)}`, soon: left <= 10 };
}
/** Shows it below the clock. */
export function showAhead(sim: Sim): void {
  const a = ahead(sim), box = $("wave"), put = (id: string, text: string) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
  box.hidden = !a;
  $("hud").classList.toggle("waved", !!a);
  if (!a) return;
  put("wave-when", a.when); put("wave-what", a.what);
  put("wave-left", sim.waves!.left && !sim.over ? `${sim.waves!.left} still here` : "");
  box.classList.toggle("soon", a.soon);
}

/** What was chosen for a match against waves. */
export interface Hold { side: Side; land: LandName; ways: Ways; outset: OutsetName }
export const isMode = (v: unknown): v is "duel" | "waves" => v === "duel" || v === "waves";
/** What was chosen before, with what is missing or of another version of the game as in `usual`. */
export function mendHold(v: unknown, usual: Hold): Hold {
  const { side, land, ways, outset } = (v ?? {}) as Partial<Record<keyof Hold, unknown>>;
  return { side: { ...usual.side, ...(side as Partial<Side> | null) }, land: isLand(land) ? land : usual.land, ways: isWays(ways) ? ways : usual.ways, outset: isOutset(outset) ? outset : usual.outset };
}

/** What makes two matches so much alike that their scores are: the land, what one begins with, and from how many directions they come. */
export interface Kind { seed: number; size: SizeName; land: LandName; outset: OutsetName; ways: Ways }
/** On an ordinary map as it was before there were lands, so that no score from then is lost. */
const keyOf = ({ seed, size, land, outset, ways }: Kind) => `${mapTag(seed, size, land)} ${outset} ${ways}`;
/** The most waves you have held in such a match, or undefined before the first. */
export const bestOf = (k: Kind): number | undefined => { const n = load<Record<string, number>>("best", {})[keyOf(k)]; return Number.isFinite(n) ? n : undefined; };
/** Keeps a score if none was better, and gives the best from before. */
export function keep(k: Kind, held: number): number | undefined {
  const before = bestOf(k);
  if (before === undefined || held > before) save("best", { ...load("best", {}), [keyOf(k)]: held });
  return before;
}
/** Whoever leaves a match has held what they have. It may be over already, with the last screen still to come. */
export function left(k: Kind, sim: Sim): void { if (sim.waves?.held) keep(k, sim.waves.held); }
/** The last screen. @param before the best there was, for whoever played it. None: nobody did, or it was the first time */
export function score(sim: Sim, name: string, mine: boolean, before?: number): { title: string; text: string; /** it beat all before it */ best: boolean } {
  const { n, held, ways } = sim.waves!;
  const text = [`${whose(mine ? "You" : name)} commander fell ${n ? `in wave ${n}` : "before the first wave"}, after ${mmss(sim.time)}.`];
  if (mine) text.push(before === undefined ? `It is your first score at this map with this ${sim.map.land === OPEN ? "" : "land, "}start and ${["one direction", "two directions", "three directions"][ways - 1]}.` : held > before ? `That is your best here. It was ${before} before.` : held === before ? "That is as many as your best here." : `Your best here is ${before}.`);
  return { title: `${mine ? "You" : name} held ${waves(held)}`, text: text.join(" "), best: mine && held > (before ?? 0) };
}
/** For the list of recorded matches. @param n the last wave that came. fell: did the match end with the commander? */
export const outcome = (n: number, fell: boolean, left: boolean): string => (fell ? `Held ${waves(Math.max(0, n - 1))}` : `${left ? "Left" : "The time was up"} ${n ? `in wave ${n}` : "before the first wave"}`);
