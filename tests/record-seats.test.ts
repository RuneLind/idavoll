/** Which model a line of a recording is about, where several of a side, or one on either side, could be meant. */
import { afterEach, describe, expect, test } from "bun:test";
import { LlmDriver } from "../src/llm/driver.ts";
import type { TurnInfo } from "../src/llm/schema.ts";
import { readLog, type Line, type Seat } from "../src/record/log.ts";
import { tell } from "../src/record/story.ts";
import { LED, MODEL, PERSON, stage } from "./generals.ts";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const INFO: TurnInfo = { text: "{}", ms: 1, inTokens: 1, outTokens: 1, costUsd: 0 }, war = { side: 0, role: "war" }, economy = { side: 0, role: "economy" }, foe = { side: 1, role: "war" };
/** A match that `go` writes in: its lines of these kinds, each with only these fields, and its story. */
function wrote(go: (s: ReturnType<typeof stage>) => void, kinds: string, fields: string, players = [LED, LED]) {
  const s = stage(players); go(s);
  const log = s.log(), pick = (l: Line) => fields.split(" ").map((k) => (l as unknown as Record<string, unknown>)[k]);
  return { lines: readLog(log).lines.filter((l) => kinds.split(" ").includes(l.e)).map(pick), story: tell(readLog(log)) };
}

test("two models of one side that have answered when the match ends each have an answer that was not used", () => {
  const { lines, story } = wrote(({ rec }) => { for (const [i, who] of [war, economy].entries()) { rec.report(who, i + 1, "r"); rec.answer(who, i + 1, INFO); } rec.close(); }, "unused", "side role turn why");
  expect(lines).toEqual([[0, "war", 1, "the match ended first"], [0, "economy", 2, "the match ended first"]]);
  expect(story.turns.map((t) => [t.role, t.unused])).toEqual([["war", "the match ended first"], ["economy", "the match ended first"]]);
});
test("an answer after the end is that of its general, and is not used", () => {
  const { lines } = wrote(({ rec }) => { rec.report(war, 1, "r"); rec.report(economy, 1, "r"); rec.end("limit"); rec.answer(war, 1, INFO); rec.close(); }, "end answer unused failed", "e role turn");
  expect(lines).toEqual([["end", undefined, undefined], ["answer", "war", 1], ["unused", "war", 1], ["failed", "economy", 1]]);
});
test("a failure with no turn is that of its general, and leaves the open turn of another one open", () => {
  const { lines, story } = wrote(({ rec }) => { rec.report(economy, 1, "r"); rec.failed(war, undefined, "no server"); rec.answer(economy, 1, INFO); rec.close(); }, "failed answer", "e role turn why");
  expect(lines).toEqual([["failed", "war", undefined, "no server"], ["answer", "economy", 1, undefined]]);
  expect(story.turns.map((t) => [t.role, t.turn, t.state])).toEqual([["economy", 1, "answered"], ["war", undefined, "failed"]]);
});
test("a new conversation is that of the general whose answer or failure tells of it", () => {
  const { lines, story } = wrote(({ rec }) => { for (const who of [war, economy]) rec.report(who, 1, "r"); rec.answer(war, 1, { ...INFO, fresh: "it was long" }); rec.failed(economy, 1, "no", { fresh: "it failed" }); rec.close(); }, "conversation answer failed", "e role turn why");
  expect(lines).toEqual([["conversation", "war", 1, "it was long"], ["answer", "war", 1, undefined], ["conversation", "economy", 1, "it failed"], ["failed", "economy", 1, "no"]]);
  expect(story.turns.map((t) => [t.role, t.fresh])).toEqual([["war", "it was long"], ["economy", "it failed"]]);
});
test("an answer or a failure of another turn than the open one is not written, and the open one stays open", () => {
  const { lines } = wrote(({ rec }) => { rec.report(war, 2, "r"); rec.answer(war, 1, INFO); rec.failed(war, 3, "no"); expect(rec["asked"].size).toBe(1); rec.answer(war, 2, INFO); rec.answer(war, 2, INFO); rec.close(); }, "answer failed", "e turn");
  expect(lines).toEqual([["answer", 2]]);
});
test("nothing is said or settled after the end", () => {
  const { lines } = wrote(({ rec }) => { rec.said(war, "go", { by: "lead", n: 1 }); rec.end("limit"); rec.said(war, "come back", { by: "lead", n: 2 }); rec.said({ side: 1 }, "well played"); rec.settled(war, 1, "done"); rec.close(); }, "said settled", "e n");
  expect(lines).toEqual([["said", 1]]);
});

describe("an order in words", () => {
  const overs = (go: Parameters<typeof wrote>[0]) => wrote(go, "", "").story.models.flatMap((m) => m.said.map((h) => [m.side, m.role, h.by, h.n, h.over?.how]));
  test("of the other side with the same number, to the same role, is another order", () => {
    expect(overs(({ rec }) => { for (const who of [war, foe]) rec.said(who, "go", { by: "lead", n: 1 }); rec.settled(foe, 1, "done"); rec.close(); })).toEqual([[0, "war", "lead", 1, undefined], [1, "war", "lead", 1, "done"]]);
  });
  test("is one from the leader: what another general said with that number is none", () => {
    expect(overs(({ rec }) => { rec.said(war, "go", { by: "lead", n: 1 }); rec.said(war, "a scout", { by: "scouting", n: 1 }); rec.settled(war, 1, "done"); rec.close(); })).toEqual([[0, "war", "lead", 1, "done"], [0, "war", "scouting", 1, undefined]]);
  });
});
test("an order by a rule that names no general is one of whoever leads the side", () => {
  const { lines, story } = wrote(({ sim, rec, units }) => { sim.issue(0, { c: "stop", units: [units[0].tank.id] }, { rule: "hold" }); rec.close(); }, "command", "from", [PERSON, MODEL]);
  expect(lines).toEqual([[{ rule: "hold" }]]);
  expect(story.orders.map((r) => [r.role, r.who, r.rule, r.turn])).toEqual([[undefined, "person", "hold", undefined]]);
});
test("an answer that does not say how much was written still counts, and the total says that there is more", () => {
  const { story } = wrote(({ rec }) => { rec.report(war, 1, "r"); rec.answer(war, 1, { ...INFO, inTokens: 7, outTokens: undefined as unknown as number }); rec.report(war, 2, "r"); rec.answer(war, 2, INFO); rec.close(); }, "", "");
  expect(story.models.find((m) => m.side === 0 && m.role === "war")!.tokens).toEqual({ in: 8, out: 1, more: true });
});

test("the driver of the second side writes what is said to it, its failures and its new conversations as its own", async () => {
  const { sim, rec, log } = stage([PERSON, MODEL]), side: Seat = { side: 1 }; let turns = 0;
  globalThis.fetch = (async (url: string) => (url.endsWith("/open") ? Response.json({ id: "x" }) : ++turns === 1 ? Response.json({ error: "gone" }, { status: 410 }) : Response.json({ ...INFO, reply: { plan: "", orders: [] }, unread: [] }))) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 1, { model: "m", effort: "low", style: "", gap: 0, wait: false }, rec);
  d.hear("give up");
  while (d.turns < 1) { d.tick(); sim.step(); rec.note(); await new Promise((ok) => setImmediate(ok)); }
  d.close(); rec.close();
  const { lines } = readLog(log()), of = (e: string) => lines.filter((l) => l.e === e);
  expect(of("said")).toMatchObject([{ to: 1, text: "give up" }]);
  expect(of("failed")).toMatchObject([{ ...side, turn: 1, why: "gone" }]);
  expect(of("conversation")).toMatchObject([{ ...side, turn: 2, why: "the server had closed the last one" }]);
  for (const l of lines) expect("role" in l).toBe(false);
});
