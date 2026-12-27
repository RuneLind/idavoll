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
/** `model`: "" when three generals have nobody over them. `generals`: those of a person. `under`: those of a model, or the three */
export interface Side { who: Who; level: Level; model: string; effort: string; style: string; gap: number; generals?: Chosen; under?: Chosen }

/** Seconds between two reports to a model with generals, at least, as long as nobody chooses otherwise: it gives fewer and better orders at that pace. */
const PACE = 10;

/** What was chosen before, as this server can play it. Without its model, or with one of three generals missing that have nobody over them, a side is one model. */
export function mend(s: Side, models: string[]): void {
  if (!models.length) return;
  const under = chosenBy(generalsOf(s.under, models)), three = s.model === "" && ROLES.every((r) => under[r.id]);
  if (models.includes(s.model) || three) s.under = under;
  else { s.model = models[0]!; delete s.under; }
}
/** The generals that play on a side, under a person or a model, or alone. */
export const generalsIn = (s: Side, models: string[]): GeneralInfo[] => (s.who === "script" ? [] : generalsOf(s.who === "you" ? s.generals : s.under, models));
/** Chooses who leads a side that models play. "" is nobody: then each general has a model, and one that had none gets the one that was on top. */
export function lead(s: Side, model: string): void {
  if (!model) s.under = Object.fromEntries(ROLES.map((r) => [r.id, s.under?.[r.id] || s.model])) as Chosen;
  const alone = !s.model;
  s.model = model;
  if (alone && model) s.gap = Math.max(s.gap, PACE);
}
/** Chooses the model of a general under a model, or "" for none. */
export function appoint(s: Side, role: keyof Chosen, model: string): void {
  s.under = { ...s.under, [role]: model };
  if (model && s.model) s.gap = Math.max(s.gap, PACE);
}

/** What is chosen for a side that models play. */
export function modelsForm(s: Side, models: string[], pick: Choice, wrote: () => void): Node[] {
  const t = el("textarea", { value: s.style, maxLength: 500, placeholder: "Optional orders, such as: rush with raiders, or turtle and build a Jotun" }) as HTMLTextAreaElement;
  t.oninput = () => { s.style = t.value; wrote(); };
  return [
    pick("Model", s.model, [...models.map((m): [string, string] => [m, modelName(m)]), ["", "Nobody: three generals agree"]], (v) => lead(s, v)),
    ...generalsForm(s.under, models, pick, (role, model) => appoint(s, role, model), s.model ? "Its generals" : "The three generals", s.model ? "Nobody: it does it itself" : null),
    ...(s.model ? [pick("Reports to it", String(s.gap), GAPS, (v) => (s.gap = Number(v)))] : []),
    el("label", {}, s.model ? "How it should play" : "How they should play", t),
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
