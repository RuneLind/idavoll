/** Reads what a general writes in place of a number or a request. Without zod, as the page of recorded matches reads with it too. */
import { ROLES } from "./role.ts";

/** What one general asks of another. `to`: "" when it does not say whom. */
export interface Asking { to: string; text: string }

/** The numbers in 3, "#3", "order 3", "1, 2" or a list of these. */
export const numbers = (v: unknown): number[] => (Array.isArray(v) ? v : [v]).flatMap((n) => { const s = String(n).replace(/\b(orders?|and)\b/gi, " "); return /^[\s\d,;&#]*$/.test(s) ? (s.match(/\d+/g) ?? []).map(Number) : []; });

const TO = new RegExp(`^\\s*(?:to\\s+)?(${ROLES.flatMap((r) => [r.name, r.title, r.id]).join("|")})\\s*[:,]\\s*(.*)$`, "is");
/** What a model with nothing to ask writes: a word for that, or a form with nothing filled in. */
const empty = (v: unknown): boolean => v == null || (typeof v === "object" ? Object.values(v).every(empty) : /^\s*(none|nothing|no|nobody|n\/a|-)?\.?\s*$/i.test(String(v)));
/** A list, one alone, "Tyr: one scout, please", or any of these as JSON in a text. `lost` gets what cannot be read. */
export function requests(v: unknown, lost: unknown[] = []): Asking[] {
  if (empty(v)) return [];
  if (Array.isArray(v)) return v.flatMap((one) => requests(one, lost));
  if (typeof v === "string") {
    let json: unknown;
    try { json = JSON.parse(v); } catch { /* most are plain words */ }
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
