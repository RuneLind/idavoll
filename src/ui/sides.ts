/** Who plays a side: what is chosen on the start screen, what of it is kept, and what the match is given. */
import type { Level } from "../ai/skirmish.ts";
import { GAPS, modelName } from "../llm/choices.ts";
import { ROLES } from "../llm/role.ts";
import type { ModelSetup } from "../llm/top.ts";
import type { Contestant, GeneralInfo } from "../record/log.ts";
import { el } from "./hud.ts";
import { modelsName } from "./names.ts";
import { chosenBy, generalsForm, generalsOf, type Choice, type Chosen } from "./staff.ts";

export type Who = "you" | "script" | "llm";
/** `model`: "" when three generals have nobody over them. `generals`: those of a person. `under`: those chosen for a model, or among the three */
export interface Side { who: Who; level: Level; model: string; effort: string; style: string; gap: number; generals?: Chosen; under?: Chosen; /** the model that was on top before nobody was: each of the three that nobody has chosen is that one */ top?: string; /** the pace before generals made it slower, until somebody chooses another */ quick?: number }

/** Seconds between two reports to a model with generals, at least, as long as nobody chooses otherwise: it gives fewer and better orders at that pace. */
const PACE = 10;

/** What was chosen before, as this server can play it. Without its model, or with one of three generals missing that have nobody over them, a side is one model. */
export function mend(s: Side, models: string[]): void {
  if (!models.length) return;
  if (models.includes(s.model) || (s.model === "" && generalsOf(led(s), models).length === ROLES.length)) s.under = chosenBy(generalsOf(s.under, models));
  else { s.model = models[0]!; delete s.under; }
  hasten(s);
}
/** The generals of a side that models play. */
const led = (s: Side): Chosen | undefined => (s.model ? s.under : Object.fromEntries(ROLES.map((r) => [r.id, s.under?.[r.id] || s.top])));
/** With the last general goes the pace that came with the first. */
function hasten(s: Side): void { if (s.quick !== undefined && !Object.values(s.under ?? {}).some(Boolean)) { s.gap = s.quick; delete s.quick; } }
/** The generals that play on a side, under a person or a model, or alone. */
export const generalsIn = (s: Side, models: string[]): GeneralInfo[] => (s.who === "script" ? [] : generalsOf(s.who === "you" ? s.generals : led(s), models));
/** Chooses who leads a side that models play, or "" for nobody. It changes nothing else, so one can look at both and go back. */
export function lead(s: Side, model: string): void {
  if (!model && s.model) s.top = s.model;
  s.model = model;
}
/** Chooses the model of a general, or "" for none. */
export function appoint(s: Side, role: keyof Chosen, model: string): void {
  s.under = { ...s.under, [role]: model };
  if (model && s.gap < PACE) { s.quick = s.gap; s.gap = PACE; }
  hasten(s);
}

/** What is chosen for a side that models play. @param playable is there a way to a model? Without one there are only the choices of one that plays alone */
export function modelsForm(s: Side, models: string[], pick: Choice, wrote: () => void, playable: boolean): Node[] {
  const t = el("textarea", { value: s.style, maxLength: 500, placeholder: "Optional orders, such as: rush with raiders, or turtle and build a Jotun" }) as HTMLTextAreaElement;
  t.oninput = () => { s.style = t.value; wrote(); };
  const one = !!s.model || !playable;
  return [
    pick("Model", playable ? s.model : s.model || (models[0] ?? ""), [...models.map((m): [string, string] => [m, modelName(m)]), ...(playable ? [["", "Nobody: three generals agree"] as [string, string]] : [])], (v) => lead(s, v)),
    ...generalsForm(led(s), playable ? models : [], pick, (role, model) => appoint(s, role, model), one ? "Its generals" : "The three generals", one ? "Nobody: it does it itself" : null),
    ...(one ? [pick("Reports to it", String(s.gap), GAPS, (v) => { s.gap = Number(v); delete s.quick; })] : []),
    el("label", {}, one ? "How it should play" : "How they should play", t),
  ];
}

/** What a side is called. */
export function nameOf(s: Side, models: string[]): string {
  return s.who === "you" ? "You" : s.who === "llm" ? modelsName(s.model || undefined, generalsIn(s, models).length) : `Script AI (${s.level})`;
}
/** Its part of the name of the folder of a recorded match. */
export function folderOf(s: Side, models: string[]): string {
  const led = generalsIn(s, models).length ? "-with-generals" : "";
  return s.who === "script" ? `script-${s.level}` : s.who === "you" ? `you${led}` : s.model ? s.model + led : "three-generals";
}
/** What the recording says of it, besides its name and its income. */
export function playedBy(s: Side, models: string[]): Omit<Contestant, "name" | "incomeMul"> {
  const all = generalsIn(s, models), generals = all.length ? { generals: all } : {};
  if (s.who === "you") return { who: "person", ...generals };
  if (s.who === "script") return { who: "script", level: s.level };
  return s.model ? { who: "model", model: s.model, effort: s.effort, gap: s.gap, style: s.style, ...generals } : { who: "model", style: s.style, ...generals };
}
/** What the models of a side are given. */
export const setupOf = (s: Side, models: string[], wait: boolean): ModelSetup => ({ model: s.model || undefined, effort: s.effort, style: s.style, gap: s.gap, wait, generals: generalsIn(s, models) });
