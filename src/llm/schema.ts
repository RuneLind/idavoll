import { z } from "zod";

/** What the model sends back each turn. Flat on purpose: fewer tokens and fewer ways to get it wrong. */
export const ORDER_KINDS = [
  "build", "produce", "cancel", "repeat", "rally", "squad", "attack", "move", "patrol", "focus", "overcharge", "assist", "reclaim", "hold", "stop",
] as const;

export const OrderSchema = z.object({
  do: z.enum(ORDER_KINDS),
  who: z.string().optional(),
  what: z.string().optional(),
  where: z.string().optional(),
  count: z.number().optional(),
  type: z.string().optional(),
  queue: z.boolean().optional(),
});

export const ReplySchema = z.object({
  plan: z.string(),
  notes: z.string().optional(),
  say: z.string().optional(),
  orders: z.array(OrderSchema),
});

/** What a general can say besides: `done` and `re` are numbers of orders from its commander, those that are over and the one that `say` is about. */
export const GeneralSchema = ReplySchema.extend({
  ask: z.array(z.object({ to: z.string(), text: z.string() })).optional(),
  done: z.array(z.number()).optional(),
  re: z.number().optional(),
});

export type LlmOrder = z.infer<typeof OrderSchema>;
export type LlmReply = z.infer<typeof GeneralSchema>;

/** What is known of a turn besides the orders in it. A failed turn has whatever part of this there was. */
export interface TurnInfo {
  /** the answer, word for word */ text: string;
  ms: number; inTokens: number; outTokens: number; costUsd: number | null;
  /** why this turn began a new conversation, if it did */ fresh?: string;
}
export interface TurnResult extends TurnInfo { reply: LlmReply; unread: Unread[] }

/** An order that could not be read, and its place among all in the answer. */
export interface Unread { at: number; order: unknown; why: string }

/** The numbers in 3, "3", "#3" or a list of these. */
const numbers = (v: unknown): number[] => (Array.isArray(v) ? v : [v]).flatMap((n) => (/^\s*#?\d+\s*$/.test(String(n)) ? [Number(String(n).replace("#", ""))] : []));
/** Pull the JSON object out of a text reply and check it. Bad single orders are dropped, not fatal: `unread` gets them. */
export function parseReply(text: string, unread: Unread[] = []): LlmReply {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("the reply holds no JSON object");
  const raw = JSON.parse(text.slice(a, b + 1)) as Record<string, unknown>;
  const orders = Array.isArray(raw.orders) ? raw.orders : [];
  if (raw.orders != null && raw.orders !== orders) unread.push({ at: 0, order: raw.orders, why: "orders is not a list" });
  const good = orders.flatMap((o, at) => {
    const tidy = o && typeof o === "object" ? Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (v === null ? [] : [[k, ["who", "what", "where", "type"].includes(k) ? (Array.isArray(v) ? v.join(",") : String(v)) : v]]))) : o;
    const r = OrderSchema.safeParse(tidy);
    if (r.success) return [r.data];
    unread.push({ at, order: o ?? null, why: r.error.issues.map((i) => [...i.path, i.message].join(": ")).join("; ") });
    return [];
  });
  const list = <T,>(l: T[]) => (l.length ? l : undefined), ask = (Array.isArray(raw.ask) ? raw.ask : [raw.ask]).flatMap((a) => (a?.to && a.text ? [{ to: String(a.to), text: String(a.text) }] : []));
  return GeneralSchema.parse({ ...raw, plan: String(raw.plan ?? ""), notes: raw.notes == null ? undefined : String(raw.notes), say: raw.say == null ? undefined : String(raw.say), ask: list(ask), done: list(numbers(raw.done)), re: numbers(raw.re)[0], orders: good });
}
