import { z } from "zod";
import { callings, numbers, requests } from "./loose.ts";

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

const toWhom = z.array(z.object({ to: z.string(), text: z.string() })).optional();
const CouncilSchema = ReplySchema.extend({ ask: toWhom });
/** `done` and `re` are numbers of orders in words: those that are over, and the one that `say` is about. */
const GeneralSchema = CouncilSchema.extend({ done: z.array(z.number()).optional(), re: z.number().optional() });
/** `orders` can be left out: a top general with all three generals leads no units. */
const TopSchema = ReplySchema.extend({ orders: z.array(OrderSchema).optional(), tell: toWhom, callOff: z.array(z.object({ to: z.string(), n: z.number() })).optional() });
/** What a model can answer, by what it is: one with a whole side, a general with a leader over it, one with nobody over it, or a top general. With an API key the form is binding. */
export const FORMS = { one: ReplySchema, general: GeneralSchema, council: CouncilSchema, top: TopSchema };
export type Form = keyof typeof FORMS;
const AnySchema = GeneralSchema.extend({ tell: TopSchema.shape.tell, callOff: TopSchema.shape.callOff });

export type LlmOrder = z.infer<typeof OrderSchema>;
export type LlmReply = z.infer<typeof AnySchema> & { /** what is in these and cannot be read */ lost?: Partial<Record<"ask" | "tell" | "callOff", unknown[]>> };

/** What is known of a turn besides the orders in it. A failed turn has whatever part of this there was. */
export interface TurnInfo {
  /** the answer, word for word */ text: string;
  ms: number; inTokens: number; outTokens: number; costUsd: number | null;
  /** why this turn began a new conversation, if it did */ fresh?: string;
}
export interface TurnResult extends TurnInfo { reply: LlmReply; unread: Unread[] }

/** An order that could not be read, and its place among all in the answer. */
export interface Unread { at: number; order: unknown; why: string }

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
  const list = <T,>(l: T[]) => (l.length ? l : undefined), lost: NonNullable<LlmReply["lost"]> = {}, read = <T,>(k: keyof typeof lost, by: (v: unknown, lost: unknown[]) => T[]) => { const no: unknown[] = [], got = by(raw[k], no); if (no.length) lost[k] = no; return list(got); };
  const reply = AnySchema.parse({ ...raw, plan: String(raw.plan ?? ""), notes: raw.notes == null ? undefined : String(raw.notes), say: raw.say == null ? undefined : String(raw.say), ask: read("ask", requests), tell: read("tell", requests), callOff: read("callOff", callings), done: list(numbers(raw.done)), re: numbers(raw.re)[0], orders: good });
  return Object.keys(lost).length ? { ...reply, lost } : reply;
}
