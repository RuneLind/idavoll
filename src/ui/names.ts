/** Texts about a side by its name. */
import { modelName } from "../llm/choices.ts";

/** Generals with nobody over them. It is the one name that is more than one. */
export const THREE = "Three generals";
/** A model, with generals under it or without. */
export const modelsName = (model: string | undefined, generals: number): string => (model === undefined ? THREE : modelName(model) + (generals ? " with generals" : ""));
/** "Opus 5.6's", "Three generals'", or "Your" at the start of a sentence. */
export const whose = (name: string): string => (name === "You" ? "Your" : `${name}${name.endsWith("s") ? "'" : "'s"}`);
/** The verb that goes with it: "sees" for "Opus 5.6", and "see" for "You" and "Three generals". */
export const verb = (name: string, one: string, many: string): string => (name === "You" || name === THREE ? many : one);
