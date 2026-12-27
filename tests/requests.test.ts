/** What a model asks of another general, or tells one, in every form that is read. */
import { describe, expect, test } from "bun:test";
import { apiProvider } from "../server/providers.ts";
import { requests } from "../src/llm/loose.ts";
import { side } from "./sides.ts";
import { camp } from "./staff.ts";

const read = (v: unknown) => { const lost: unknown[] = [], got = requests(v, lost); return lost.length ? "told" : got.length ? got.map((a) => `${a.to || "?"} < ${a.text}`).join(" + ") : "nothing"; };
const WORDS = "one scout, please";
/** By what is asked: what comes of it for each of whom. "nothing": it asks for nothing. "told": the model reads that this cannot be read. Else who gets it, or "?" when it does not say whom, and what. */
const TABLE: [what: string, texts: unknown[], Record<"nobody" | "nothing" | "name" | "stranger", string>][] = [
  ["no text", [undefined, null], { nobody: "nothing", nothing: "nothing", name: "told", stranger: "told" }],
  ["an empty text", ["", "  ", "\n"], { nobody: "nothing", nothing: "nothing", name: "told", stranger: "told" }],
  ["a word for nothing", ["No.", "no", "none", "None.", "Nothing", "nobody", "N/A"], { nobody: "nothing", nothing: "nothing", name: "TO < TEXT", stranger: "nothing" }],
  ["only a dash or a dot", ["-", "–", "—", ".", "..."], { nobody: "nothing", nothing: "nothing", name: "nothing", stranger: "nothing" }],
  ["words", [WORDS, "No, we need it", "none left", "nothing at F7", "ok", "Nei."], { nobody: "? < TEXT", nothing: "? < TEXT", name: "TO < TEXT", stranger: "TO < TEXT" }],
];
const WHO = { nobody: [undefined, null, "", " "], nothing: ["none", "None.", "nobody", "-", "N/A"], name: ["Tyr", "njord", "war", "marshal", "scout master", "all", "Njord and Tyr", "commander", "your commander"], stranger: ["Heimdall", "the north"] } as const;
const FORMS: [string, (o: object) => unknown][] = [["an object", (o) => o], ["a list", (o) => [o]], ["JSON in a text", (o) => JSON.stringify(o)], ["a list of JSON", (o) => [JSON.stringify(o)]], ["JSON of a list", (o) => JSON.stringify([o])], ["a list in a list", (o) => [[o]]]];

describe("a request", () => {
  for (const [form, put] of FORMS) for (const [what, texts, comes] of TABLE) for (const who of Object.keys(WHO) as (keyof typeof WHO)[]) test(`as ${form} with ${what} to ${{ nobody: "nobody", nothing: "a word for nobody", name: "a name", stranger: "a name that is nobody's" }[who]}`, () => {
    for (const to of WHO[who]) for (const text of texts) expect([to, text, read(put({ to, text }))]).toEqual([to, text, comes[who].replace("TO", String(to)).replace("TEXT", String(text))]);
  });
  /** In a text a name counts when it is somebody's, as "Enemy: nine tanks" names nobody. */
  const TEXTS: [string, string][] = [
    ["", "nothing"], [" ", "nothing"], ["No.", "nothing"], ["none", "nothing"], ["-", "nothing"], [": -", "nothing"], [": none", "nothing"], [WORDS, `? < ${WORDS}`], [`: ${WORDS}`, `? < ${WORDS}`],
    ["Tyr", "told"], ["Tyr:", "told"], ["Tyr: ", "told"], ["to Tyr:", "told"], ["scout master", "told"], ["Tyr: No.", "Tyr < No."], ["Tyr, no", "Tyr < no"], ["Tyr: none", "Tyr < none"], ["war: Nothing.", "war < Nothing."], ["to Njord: no", "Njord < no"], ["Tyr: -", "nothing"], ["Tyr: ...", "nothing"], [`Tyr: ${WORDS}`, `Tyr < ${WORDS}`], [`to Tyr, ${WORDS}`, `Tyr < ${WORDS}`],
    ["Heimdall", "? < Heimdall"], ["Heimdall: No.", "? < Heimdall: No."], ["Enemy: nine tanks", "? < Enemy: nine tanks"], ["No, one scout", "? < No, one scout"], ['{"to":"Tyr","text":"one sc', "told"], ['[{"to":"Tyr"', "told"], ["5", "told"], ["[now] one scout", "? < [now] one scout"],
  ];
  for (const [form, put] of [["a text", (t) => t], ["a list", (t) => [t]], ["JSON", (t) => JSON.stringify(t)], ["the text of one to nobody", (t) => ({ text: t })], ["the text of one to a word for nobody", (t) => ({ to: "none", text: t })]] as [string, (t: string) => unknown][]) test(`that is only words, as ${form}`, () => {
    for (const [text, comes] of TEXTS) expect([text, read(put(text))]).toEqual([text, comes]);
  });
});

describe('"No." is an answer', () => {
  test("which goes to the general who asked, whoever leads them", async () => {
    for (const c of [camp(["economy", "scouting"]), side(), side({ top: false })]) for (const [i, ask] of [[{ to: "Njord", text: "No." }], "Njord: none"].entries()) {
      c.models.economy.next.push({ ask: { to: "Bragi", text: i ? "a look at C3, please" : "is the metal in the south free?" } }); c.models.scouting.next.push(...(i ? [] : [{}]), { ask }); await c.on(130);
      expect(c.models.economy.reports.some((r) => r.text.includes(`REQUEST FROM ANOTHER GENERAL Bragi: "${i ? "none" : "No."}"`))).toBe(true); for (const r of c.models.scouting.reports) expect(r.text).not.toContain("cannot be read");
    }
  });
  test("also a second time within half a minute, when something else was asked meanwhile, and not when it was not", async () => {
    const c = camp(["economy", "scouting"]), ask = async (who: "economy" | "scouting", text: string) => { c.models[who].next.push({ ask: { to: who === "economy" ? "Bragi" : "Njord", text } }); c.staff.tell(who, "ask"); await c.on(3); };
    await ask("economy", "is m4 free?"); await ask("scouting", "No."); await ask("scouting", "No."); await ask("economy", "and is there a radar at H8?"); await ask("scouting", "No."); await ask("economy", "is m4 free?"); await ask("scouting", "No.");
    expect(c.talk("ask")).toEqual(["Njord to Bragi: is m4 free?", "Bragi to Njord: No.", "Njord to Bragi: and is there a radar at H8?", "Bragi to Njord: No."]);
  });
  test("of a top general to one of its own", async () => { const c = side(); c.models.top.next.push({ tell: { to: "Tyr", text: "No." } }); await c.on(12); expect(c.last("war")).toContain('1 NEW "No."'); });
  test("over the API too, where the form is binding, and one with nothing filled in asks for nothing", async () => {
    const answer = { plan: "", orders: [], ask: [{ to: "Njord", text: "No." }, { to: "none", text: "none" }, { to: "Tyr", text: "" }] }, client = { messages: { create: async () => ({ content: [{ type: "text", text: JSON.stringify(answer) }], stop_reason: "end_turn", usage: {} }) } };
    const { reply } = await apiProvider(client as never).open({ model: "claude-haiku-5-5", effort: "low", system: "", form: "general" }).turn("");
    expect([reply.ask, reply.lost]).toEqual([[{ to: "Njord", text: "No." }], { ask: [{ to: "Tyr", text: "" }] }]);
  });
});
