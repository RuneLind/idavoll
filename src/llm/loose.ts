/** Reads what a model writes in place of a number, a request or an order in words. Without zod, as the page of recorded matches reads with it too. */
import { ROLES } from "./role.ts";

/** What one general asks of another, or a top general tells one. `to`: "" when it does not say whom. */
export interface Asking { to: string; text: string }
/** Which order of whom is called off. */
export interface Calling { to: string; n: number }

/** The numbers in 3, "#3", "order 3", "1, 2" or a list of these. */
export const numbers = (v: unknown): number[] => (Array.isArray(v) ? v : [v]).flatMap((n) => { const s = String(n).replace(/\b(orders?|and)\b/gi, " "); return /^[\s\d,;&#]*$/.test(s) ? (s.match(/\d+/g) ?? []).map(Number) : []; });

const NAMES = `(?:${ROLES.flatMap((r) => [r.name, r.title, r.id]).join("|")}|all)\\b`, LIST = `^\\s*(?:to\\s+)?(${NAMES}(?:\\s*(?:(?:[,&]|\\band\\b)\\s*)+${NAMES})*)`, TO = new RegExp(`${LIST}\\s*(?:[:,](.*))?$`, "is"), OFF = new RegExp(`${LIST}\\s*[:,]?(.*)$`, "is");
/** Somebody's name beside one that is nobody's: "Tyr and Odin: hold". */
const BESIDE = new RegExp(`^\\s*(?:to\\s+)?((?=[^:]*\\b${NAMES})\\p{L}+(?:\\s*(?:&|\\band\\b)\\s*\\p{L}+)+)\\s*:(.*)$`, "isu"), SOMEBODY = new RegExp(`\\b(${NAMES}|commander\\b)`, "i");
/** A word or a sign for nothing. "No." is one too, but an answer when it is for somebody. */
export const isNothing = (v: unknown): boolean => v == null || /^\s*(none|nothing|no|nobody|n\/a)?[\s.…–—-]*$/i.test(String(v));
/** What a model with nothing to ask writes: a word for that, or a form with nothing filled in. */
const empty = (v: unknown): boolean => (v != null && typeof v === "object" ? Object.values(v).every(empty) : isNothing(v));
/** Not a letter and not a number, but something like a dash. */
const isDash = (text: string): boolean => /^[\s.…–—-]*[.…–—-][\s.…–—-]*$/.test(text);
const jsonIn = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; /* most are plain words */ } };
/** Several names in a list are as good as in a text. */
const names = (to: unknown): unknown => (Array.isArray(to) && to.every((one) => typeof one !== "object") ? to.join(", ") : to);
/** A list, one alone, "Tyr: one scout, please", or any of these as JSON in a text. A word for nothing asks for nothing, unless it is for somebody: then it is an answer. `lost` gets what cannot be read. */
export function requests(v: unknown, lost: unknown[] = []): Asking[] {
  if (empty(v)) return [];
  if (Array.isArray(v)) return v.flatMap((one) => requests(one, lost));
  let to: unknown, text: unknown;
  if (typeof v === "string") {
    const json = jsonIn(v);
    if (json !== undefined) return requests(json, lost);
    const named = TO.exec(v) ?? BESIDE.exec(v);
    if (named) { to = named[1]; text = (named[2] ?? "").trimStart(); }
    else { const words = v.replace(/^[\s:]+/, ""); if (isNothing(words)) return []; if (!/^(\{|\[\s*["{])/.test(words)) return [{ to: "", text: words }]; } // else it is JSON that broke off
  } else if (typeof v === "object") ({ to, text } = v as { to?: unknown; text?: unknown });
  to = names(to);
  const plain = (p: unknown) => ["string", "number"].includes(typeof p) && !!String(p).trim();
  if (plain(text)) {
    if (isNothing(to)) return requests(String(text), lost);
    if (plain(to)) return isDash(String(text)) || (isNothing(text) && !SOMEBODY.test(String(to))) ? [] : [{ to: String(to), text: String(text) }];
  }
  lost.push(v);
  return [];
}
/** The same for what is called off: { to: "Tyr", n: 3 }, "Tyr: 3", or { to: "Tyr", n: [3, 4] }. */
export function callings(v: unknown, lost: unknown[] = []): Calling[] {
  if (empty(v)) return [];
  if (Array.isArray(v)) return v.flatMap((one) => callings(one, lost));
  let to: unknown, n: unknown;
  if (typeof v === "string") {
    const json = jsonIn(v);
    if (typeof json === "object") return callings(json, lost);
    { const words = typeof json === "string" ? json : v; [, to, n] = BESIDE.exec(words) ?? OFF.exec(words) ?? []; }
  } else if (typeof v === "object") ({ to, n } = v as { to?: unknown; n?: unknown });
  to = names(to);
  const all = numbers(n);
  if (typeof to === "string" && to.trim() && all.length) return all.map((one) => ({ to: to.trim(), n: one }));
  lost.push(v);
  return [];
}
