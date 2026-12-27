/** Reads what a model writes in place of a number, a request or an order in words. Without zod, as the page of recorded matches reads with it too. */
import { ROLES } from "./role.ts";

/** What one general asks of another, or a top general tells one. `to`: "" when it does not say whom. */
export interface Asking { to: string; text: string }
/** Which order of whom is called off. */
export interface Calling { to: string; n: number }

/** The numbers in 3, "#3", "order 3", "1, 2" or a list of these. */
export const numbers = (v: unknown): number[] => (Array.isArray(v) ? v : [v]).flatMap((n) => { const s = String(n).replace(/\b(orders?|and)\b/gi, " "); return /^[\s\d,;&#]*$/.test(s) ? (s.match(/\d+/g) ?? []).map(Number) : []; });

const NAMES = ROLES.flatMap((r) => [r.name, r.title, r.id]).join("|"), TO = new RegExp(`^\\s*(?:to\\s+)?(${NAMES}|all)\\s*[:,]\\s*(.*)$`, "is"), OFF = new RegExp(`^\\s*(${NAMES}|all)\\b\\s*[:,]?(.*)$`, "is");
/** What a model with nothing to ask writes: a word for that, or a form with nothing filled in. */
const empty = (v: unknown): boolean => v == null || (typeof v === "object" ? Object.values(v).every(empty) : /^\s*(none|nothing|no|nobody|n\/a|-)?\.?\s*$/i.test(String(v)));
const jsonIn = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; /* most are plain words */ } };
/** A list, one alone, "Tyr: one scout, please", or any of these as JSON in a text. `lost` gets what cannot be read. */
export function requests(v: unknown, lost: unknown[] = []): Asking[] {
  if (empty(v)) return [];
  if (Array.isArray(v)) return v.flatMap((one) => requests(one, lost));
  if (typeof v === "string") {
    const json = jsonIn(v);
    if (json !== undefined) return requests(json, lost);
    const [, to = "", text = v] = TO.exec(v) ?? [];
    if (!empty(text) && !/^\s*(\{|\[\s*["{])/.test(text)) return [{ to, text }];
  } else if (typeof v === "object") {
    const { to, text } = v as { to?: unknown; text?: unknown }, plain = (p: unknown) => ["string", "number"].includes(typeof p) && !!String(p).trim();
    if (plain(text) && !empty(text)) { if (plain(to)) return [{ to: String(to), text: String(text) }]; if (to == null || to === "") return requests(String(text), lost); }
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
    [, to, n] = OFF.exec(typeof json === "string" ? json : v) ?? [];
  } else if (typeof v === "object") ({ to, n } = v as { to?: unknown; n?: unknown });
  const all = numbers(n);
  if (typeof to === "string" && to.trim() && all.length) return all.map((one) => ({ to: to.trim(), n: one }));
  lost.push(v);
  return [];
}
