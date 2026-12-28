/** What a model asks of another general, or tells one, in every form that is read. */
import { describe, expect, test } from "bun:test";
import Anthropic from "@anthropic-ai/sdk";
import { apiProvider } from "../server/providers.ts";
import { callings, requests } from "../src/llm/loose.ts";
import type { RoleId } from "../src/llm/role.ts";
import type { Form } from "../src/llm/schema.ts";
import { side } from "./sides.ts";
import { camp } from "./staff.ts";

const read = (v: unknown) => { const lost: unknown[] = [], got = requests(v, lost); return lost.length ? "told" : got.length ? got.map((a) => `${a.to || "?"} < ${a.text}`).join(" + ") : "nothing"; };
const WORDS = "one scout, please";
/** By what is asked: what comes of it for each of whom. "nothing": it asks for nothing. "told": the model reads that this cannot be read. Else who gets it, or "?" when it does not say whom, and what. */
const TABLE: [what: string, texts: unknown[], Record<"nobody" | "nothing" | "name" | "stranger", string>][] = [
  ["no text", [undefined, null], { nobody: "nothing", nothing: "nothing", name: "told", stranger: "told" }],
  ["an empty text", ["", "  ", "\n"], { nobody: "nothing", nothing: "nothing", name: "told", stranger: "told" }],
  ["a word for nothing", ["No.", "no", "none", "None.", "Nothing", "nobody", "N/A"], { nobody: "nothing", nothing: "nothing", name: "TO < TEXT", stranger: "nothing" }],
  ["only a dash or a dot", ["-", "–", "—", ".", "...", "…", " … "], { nobody: "nothing", nothing: "nothing", name: "nothing", stranger: "nothing" }],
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
    ["Tyr", "told"], ["Tyr:", "told"], ["Tyr: ", "told"], ["to Tyr:", "told"], ["scout master", "told"], ["Tyr: No.", "Tyr < No."], ["Tyr, no", "Tyr < no"], ["Tyr: none", "Tyr < none"], ["war: Nothing.", "war < Nothing."], ["to Njord: no", "Njord < no"], ["Tyr: -", "nothing"], ["Tyr: ...", "nothing"], ["…", "nothing"], ["Tyr: …", "nothing"], [`Tyr: ${WORDS}`, `Tyr < ${WORDS}`], [`to Tyr, ${WORDS}`, `Tyr < ${WORDS}`],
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
});

describe("with an API key", () => {
  const good = { do: "stop", who: "army" };
  /** One turn with a model that answers this. */
  const turn = async (text: string | null, form: Form = "one", stop_reason = "end_turn") => {
    let sent = ""; const stub = Bun.serve({ port: 0, async fetch(req) { sent = await req.text(); return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason, stop_sequence: null, content: text === null ? [] : [{ type: "text", text }], usage: { input_tokens: 3, output_tokens: 2 } }); } });
    const s = apiProvider(new Anthropic({ apiKey: "test", baseURL: stub.url.href, maxRetries: 0 })).open({ model: "claude-haiku-5-5", effort: "low", system: "", form });
    try { return { got: await s.turn("r").then((r) => r, (e: Error) => e), again: await s.turn("r").then(() => JSON.parse(sent).messages.length, () => JSON.parse(sent).messages.length), sent: JSON.parse(sent) }; } finally { s.close(); void stub.stop(true); }
  };
  test("something small in the wrong form costs only itself", async () => {
    for (const [form, wrote, reply, unread] of [
      ["top", { tell: { to: "Tyr", text: "hold F7" } }, { tell: [{ to: "Tyr", text: "hold F7" }] }, 0], ["one", { orders: [good, { do: "produce", what: "tank", count: "2" }] }, {}, 1], ["one", { orders: [{ do: "dance" }, good] }, {}, 1], ["one", { say: null }, {}, 0],
      ["general", { done: "1, 2", re: "#1" }, { done: [1, 2], re: 1 }, 0], ["council", { ask: [{ to: "Njord", text: "No." }, { to: "Tyr", text: "" }] }, { ask: [{ to: "Njord", text: "No." }], lost: { ask: [{ to: "Tyr", text: "" }] } }, 0],
    ] as [Form, object, object, number][]) {
      const { got, again } = await turn(JSON.stringify({ plan: "p", orders: [good], ...wrote }), form);
      expect([wrote, got]).toMatchObject([wrote, { reply: { plan: "p", orders: [good], ...reply } }]); expect([wrote, (got as { unread: unknown[] }).unread.length, again]).toEqual([wrote, unread, 3]);
    }
  });
  test("one that was refused, cut off or empty is a failed turn, and the conversation goes on without it", async () => {
    const whole = JSON.stringify({ plan: "p", orders: [good] });
    for (const [text, stop, why] of [["I cannot do that.", "refusal", "no usable answer (refusal)"], [null, "refusal", "no usable answer (refusal)"], [whole, "max_tokens", "no usable answer (max_tokens)"], [whole.slice(0, -4), "max_tokens", "no usable answer (max_tokens)"], [null, "end_turn", "no usable answer (end_turn)"], ["", "end_turn", "no usable answer (end_turn)"], ["no", "end_turn", "the reply holds no JSON object"]] as [string | null, string, string][]) {
      const { got, again } = await turn(text, "one", stop); expect([text, stop, (got as Error).message, again]).toEqual([text, stop, why, 1]); expect(got).toMatchObject({ turn: { text: text ?? "", inTokens: 3, outTokens: 2 } });
    }
  });
  test("each model is sent the form that it can answer in", async () => {
    for (const [form, has] of [["one", ""], ["general", "ask done re"], ["council", "ask"], ["top", "tell callOff"]] as [Form, string][]) { const { format } = (await turn("{}", form)).sent.output_config; expect([form, format.type, Object.keys(format).sort(), ["ask", "done", "re", "tell", "callOff"].filter((k) => k in format.schema.properties).join(" ")]).toEqual([form, "json_schema", ["schema", "type"], has]); }
  });
});

describe("whom a model means", () => {
  /** How it writes that, whom that is, and which part of it is nobody's: with all three, or without Bragi. */
  const NAMES: [to: string | string[], got: string, not?: string, without?: true][] = [
    ["Tyr", "Tyr"], ["marshal", "Tyr"], ["war", "Tyr"], ["scout master", "Bragi"], ["all", "Njord Bragi Tyr"], ["all", "Njord Tyr", "", true],
    ["Bragi and Tyr", "Bragi Tyr"], ["Tyr, Bragi", "Tyr Bragi"], ["Bragi & Tyr", "Bragi Tyr"], [["Bragi", "Tyr"], "Bragi Tyr"], [["Tyr"], "Tyr"], ["Bragi, Tyr and Njord", "Bragi Tyr Njord"],
    ["Tyr, all", "Tyr Njord Bragi"], [["all", "Tyr"], "Njord Bragi Tyr"], ["Tyr, marshal", "Tyr"], ["Bragi, scout master, and Tyr", "Bragi Tyr"], [["Tyr", "marshal"], "Tyr"],
    ["Tyr and Odin", "Tyr", "Odin"], ["Odin and Tyr", "Tyr", "Odin"], [["Tyr", "Odin", "Thor"], "Tyr", "Odin and Thor"], ["Bragi, Tyr", "Tyr", "Bragi", true], ["Bragi and Odin", "", "Bragi and Odin", true], ["Heimdall", "", "Heimdall"], ["Bragi", "", "Bragi", true],
  ];
  const told = (reports: { text: string }[], of: string) => reports.flatMap((r) => (/^ORDERS THAT FAILED (.*)$/m.exec(r.text)?.[1] ?? "").split("; ").filter((p) => p.startsWith(of)));
  const each = (use: (to: string | string[], got: string[], not: string, roles: RoleId[], form: string, put: (key: "text" | "n", v: string | number) => unknown) => Promise<void>) => async () => {
    for (const [to, got, not = "", without] of NAMES) for (const form of ["an object", "a text"]) {
      if (form === "a text" && (typeof to !== "string" || (/Heimdall|Bragi and Odin/.test(to)))) continue; // a text that begins with nobody's name does not say whom
      await use(to, got.split(" ").filter(Boolean), not, without ? ["economy", "war"] : ["economy", "scouting", "war"], form, (key, v) => (form === "a text" ? `${to as string}: ${v}` : { to, [key]: v }));
    }
  };
  const to = (roles: RoleId[]) => (roles.length > 2 ? 'Njord, Bragi, Tyr or "all"' : 'Njord, Tyr or "all"');
  test("who tells its generals: each of them once, and it reads who is nobody", each(async (whom, got, not, roles, form, put) => {
    const c = side({ roles }); c.models.top.next.push({ tell: put("text", "hold F7") }); await c.on(115);
    expect([whom, form, c.lines("said").map((l) => [l.role, l.n, l.text])]).toEqual([whom, form, got.map((n) => [c.staff.generals.find((g) => g.post.name === n)!.role, 1, "hold F7"])]);
    expect([whom, form, c.talk("me")]).toEqual([whom, form, !got.length ? [] : [`${got.length > 1 && got.length === roles.length ? "all" : got.join(" and ")}: hold F7`]]);
    expect([whom, form, told(c.models.top.reports, "tell")]).toEqual([whom, form, not ? [`tell ${not}: there is no such general, "to" is ${to(roles)}`] : []]);
  }));
  test("who calls an order off", each(async (whom, got, not, roles, form, put) => {
    const c = side({ roles }); c.models.top.next.push({ tell: { to: "all", text: "hold F7" } }, { callOff: put("n", 1) }); await c.on(215);
    expect([whom, form, c.lines("settled").map((l) => l.role)]).toEqual([whom, form, got.map((n) => c.staff.generals.find((g) => g.post.name === n)!.role)]);
    expect([whom, form, told(c.models.top.reports, "callOff")]).toEqual([whom, form, not ? [`callOff ${not} 1: there is no such general, "to" is ${to(roles)}`] : []]);
  }));
  test("who calls an order off for nobody: it reads that it does not say whom, and the order stands", async () => {
    for (const nobody of ["none", "Nobody", "-", "n/a", ["none", "-"]]) {
      const c = side(), why = `it does not say whom, "to" is ${to(["economy", "scouting", "war"])}`; c.models.top.next.push({ tell: { to: "Tyr", text: "hold F7" } }, { callOff: { to: nobody, n: 1 } }); await c.on(215);
      expect([nobody, told(c.models.top.reports, "callOff"), c.g("war").orders.map((o) => o.text)]).toEqual([nobody, [`callOff 1: ${why}`], ["hold F7"]]);
      expect([nobody, c.lines("words").map((l) => l.callOff)]).toEqual([nobody, [[], [{ got: [], lost: [why] }]]]);
    }
  });
  test("who asks others: never the one that asks", async () => {
    for (const top of [true, false]) await each(async (whom, all, not, roles, form, put) => {
      if (!top && roles.length < 3) return; // with nobody over them there are always three
      const c = side({ roles, top }), several = all.length + not.split(" and ").filter(Boolean).length > 1, got = all.filter((n) => n !== "Njord"), others = roles.length > 2 ? "Bragi or Tyr" : "Tyr"; c.models.economy.next.push({ ask: put("text", "a scout, please") }); await c.on(130);
      expect([top, whom, form, c.talk("ask")]).toEqual([top, whom, form, got.map((n) => `Njord to ${n}: a scout, please`)]);
      expect([top, whom, form, c.talk("say")]).toEqual([top, whom, form, top && not ? [`Njord: for ${not}: a scout, please`] : []]);
      expect([top, whom, form, told(c.models.economy.reports, "ask")]).toEqual([top, whom, form, !not || (top && !several) ? [] : not.split(" and ").map((n) => `ask ${n}: ${top ? `there is no such general, so your commander has it. "to" is ${others}` : `"to" is ${others}`}`)]);
    })();
  });
  test("a general that names itself beside another asks only that one, and one that names only itself is told as before", async () => {
    const c = side({ top: false }), led = side(); for (const s of [c, led]) { s.models.war.next.push({ ask: [{ to: "Tyr and Njord", text: "metal" }, { to: "Tyr", text: "a scout" }] }); await s.on(130); }
    expect([c.talk("ask"), told(c.models.war.reports, "ask")]).toEqual([["Tyr to Njord: metal"], ['ask Tyr: "to" is Njord or Bragi']]); expect([led.talk("ask"), led.talk("say"), told(led.models.war.reports, "ask")]).toEqual([["Tyr to Njord: metal"], ["Tyr: a scout"], []]);
  });
  test("one that has no turns left takes nothing, and the others do", async () => {
    for (const top of [true, false]) { const c = side({ top }); c.g("scouting").spent = true; c.models.economy.next.push({ ask: { to: "all", text: "metal" } }); await c.on(130); expect([top, c.talk("ask"), c.talk("say"), told(c.models.economy.reports, "ask")]).toEqual([top, ["Njord to Tyr: metal"], top ? ["Njord: for Bragi: metal"] : [], [`ask Bragi: Bragi has no turns left and does nothing more, so ${top ? "your commander has it" : "do without"}`]]); }
  });
  test("a text with more than one name is read as far as they go", () => {
    const off = (v: unknown) => { const lost: unknown[] = [], got = callings(v, lost); return lost.length ? "told" : got.map((o) => `${o.to} ${o.n}`).join(" + "); };
    for (const [text, comes] of [["Njord and Tyr: hold", "Njord and Tyr < hold"], ["to Njord, Tyr: hold", "Njord, Tyr < hold"], ["Njord, quartermaster: hold", "Njord, quartermaster < hold"], ["Tyr and Odin: hold", "Tyr and Odin < hold"], ["Tyr, all tanks home", "Tyr < all tanks home"], ["Tyr, Njord needs you", "Tyr < Njord needs you"], ["Tyr, two tanks and a scout: now", "Tyr < two tanks and a scout: now"], ["Tyr: hold and tell Njord: now", "Tyr < hold and tell Njord: now"], ["tanks and scouts: hold", "? < tanks and scouts: hold"], ["Tyr and Njord hold", "? < Tyr and Njord hold"]] as const) expect([text, read(text)]).toEqual([text, comes]);
    for (const [text, comes] of [["Njord and Tyr: 3", "Njord and Tyr 3"], ["Tyr 3 and 4", "Tyr 3 + Tyr 4"], ["Tyr, 3", "Tyr 3"], ["all: 2", "all 2"], ["Njord, quartermaster 3", "Njord, quartermaster 3"], ["Tyr and Odin: 3", "Tyr and Odin 3"], ["Tyr and soon", "told"]] as const) expect([text, off(text)]).toEqual([text, comes]);
  });
});
