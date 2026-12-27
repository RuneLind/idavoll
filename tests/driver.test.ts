import { afterEach, describe, expect, test } from "bun:test";
import { GAPS, modelName } from "../src/llm/choices.ts";
import { LlmDriver } from "../src/llm/driver.ts";
import { SIZES } from "../src/sim/defs.ts";
import { Sim } from "../src/sim/sim.ts";
import { MODELS } from "../server/providers.ts";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

/** Plays `ticks` ticks against a model that needs `think` ticks. Gives the ticks at which a report went out. */
async function play({ gap, wait = false }: { gap: number; wait?: boolean }, ticks: number, think: number): Promise<number[]> {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), sent: number[] = [];
  let answer: (() => void) | null = null;
  globalThis.fetch = (async (url: string) => {
    if (url.endsWith("/open")) return Response.json({ id: "x" });
    if (url.endsWith("/close")) return Response.json({ ok: true });
    sent.push(sim.tick);
    await new Promise<void>((ok) => { answer = ok; });
    return Response.json({ reply: { plan: "", orders: [] }, ms: 1, costUsd: null });
  }) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap, wait });
  const settle = () => new Promise((ok) => setImmediate(ok)); // no timer: thousands of those take seconds, and far more on a busy machine
  for (let thought = 0; sim.tick < ticks; ) {
    if (d.busy && ++thought > think) { answer!(); thought = 0; await settle(); }
    if (wait && d.busy) continue; // as in main.ts: the clock stands still
    d.tick(); sim.step(); await settle();
  }
  d.close();
  return sent;
}
/** Ticks from one report to the next. Not from the first: opening the conversation makes it look a tick late. */
const steps = (at: number[]) => at.slice(2).map((t, i) => t - at[i + 1]!);

test("a report shows what the last orders did, also with no pause", async () => {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), b = sim.commander(0)!, at = sim.findPlacement("land_factory", b.x + 90, b.z)!, reports: string[] = [];
  const f = sim.spawn("land_factory", 0, at.x, at.z, 1);
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/open")) return Response.json({ id: "x" });
    if (url.endsWith("/turn")) reports.push(JSON.parse(String(init.body)).report);
    return Response.json({ reply: { plan: "", orders: reports.length === 1 ? [{ do: "produce", who: `#${f.id}`, what: "tank", count: 2 }] : [] }, ms: 1, costUsd: null });
  }) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false });
  while (reports.length < 2 && sim.tick < 50) { d.tick(); sim.step(); await new Promise((ok) => setTimeout(ok, 1)); }
  d.close();
  const line = (i: number) => reports[i]!.split("\n").find((l) => l.includes(`#${f.id} land_factory`)) ?? "no such line";
  expect(line(0)).toContain("EMPTY");
  expect(line(1)).toContain("making tank");
});

describe("the pause between reports", () => {
  test("with no pause the next report goes out once the model has answered, and never before", async () => {
    const s = steps(await play({ gap: 0 }, 200, 12));
    expect(s.length).toBeGreaterThan(10);
    for (const n of s) { expect(n).toBeGreaterThanOrEqual(12); expect(n).toBeLessThanOrEqual(14); }
  });
  test("a pause counts from the last report, not from the answer", async () => {
    expect(new Set(steps(await play({ gap: 5 }, 300, 12)))).toEqual(new Set([50]));
  });
  test("with the clock stopped the match still moves a second between reports", async () => {
    expect(new Set(steps(await play({ gap: 0, wait: true }, 100, 3)))).toEqual(new Set([10]));
    expect(new Set(steps(await play({ gap: 3, wait: true }, 200, 3)))).toEqual(new Set([30]));
  });
  test("a match with no pause is not cut short after 500 turns", async () => {
    expect((await play({ gap: 0 }, 1150, 0)).length).toBeGreaterThan(550);
  }, 60_000);
  test("with no pause a failing model is still left alone for longer after each failure", async () => {
    const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), sent: number[] = [];
    globalThis.fetch = (async (url: string) => {
      if (url.endsWith("/open")) return Response.json({ id: "x" });
      if (url.endsWith("/turn")) sent.push(sim.tick);
      return Response.json({ error: "down" }, { status: 502 });
    }) as unknown as typeof fetch;
    const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false });
    while (sent.length < 4 && sim.tick < 300) { d.tick(); sim.step(); await new Promise((ok) => setTimeout(ok, 1)); }
    d.close();
    const waits = sent.slice(1).map((t, i) => t - sent[i]!);
    expect(waits.length).toBe(3);
    waits.forEach((n, i) => { expect(n).toBeGreaterThanOrEqual(20 * (i + 1)); expect(n).toBeLessThanOrEqual(20 * (i + 1) + 5); });
  });
});

test("the menu names every model and offers no pause", () => {
  expect(MODELS.map(modelName)).toEqual(["Opus 5.6", "Sonnet 5.6", "Haiku 5.5", "Fable 5.2", "Opus 5.5", "Opus 5"]);
  expect(GAPS.map(([v]) => Number(v))).toEqual([0, 3, 5, 10, 20]);
});

test("a model is asked until it has had the turns that a map of its size has, and not once more", async () => {
  for (const size of Object.values(SIZES)) {
    const sim = new Sim(7, [{ name: "A" }, { name: "B" }], size.name), d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false }); let asked = 0;
    globalThis.fetch = (async (url: string) => { if (url.endsWith("/turn")) asked++; return Response.json(url.endsWith("/open") ? { id: "x" } : { reply: { plan: "", orders: [] }, ms: 1, costUsd: null }); }) as unknown as typeof fetch;
    d.turns = size.turns - 2; expect([size.name, d.status]).toEqual([size.name, "next report in 1 s"]);
    for (let i = 0; i < 40; i++) { d.tick(); sim.step(); await new Promise((ok) => setImmediate(ok)); }
    expect([size.name, asked, d.turns, d.status]).toEqual([size.name, 2, size.turns, "turn limit reached"]);
    d.close();
  }
});

test("a turn that failed has told an LLM player nothing, and only one that it was asked in is its fault", async () => {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), reports: string[] = [], status = [0, 410, 502, 0]; let full = true;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/open")) return full ? Response.json({ error: "no room" }, { status: 429 }) : Response.json({ id: "x" });
    if (url.endsWith("/close")) return Response.json({ ok: true });
    reports.push(JSON.parse(String(init.body)).report); const s = status.shift();
    return s ? Response.json({ error: s === 410 ? "gone" : "Overloaded" }, { status: s }) : Response.json({ reply: { plan: "", orders: reports.length === 1 ? [{ do: "build", what: "castle" }] : [] }, unread: [], ms: 1, costUsd: null });
  }) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false }), on = async (n: number) => { for (let i = 0; i < n; i++) { d.tick(); sim.step(); await new Promise((ok) => setTimeout(ok, 1)); } };
  d.hear("give up"); await on(30); expect([d.error, reports]).toEqual(["no contact", []]);
  full = false; for (let i = 0; i < 400 && reports.length < 4; i++) await on(1);
  d.close(); const [a, b, c, e] = reports as [string, string, string, string], blamed = "your last answer was not usable (Overloaded)", castle = 'no structure called "castle"';
  expect(a).toContain("give up"); expect(a).not.toContain("not usable");
  expect([b.includes(castle), b.includes("give up"), b.includes("not usable")]).toEqual([true, false, false]);
  expect([c.includes(castle), c.includes("not usable")]).toEqual([true, false]); // the server had closed the conversation
  expect([e.includes(castle), e.includes(blamed)]).toEqual([true, true]);
});

test("what the opponent said comes again after a turn that failed, and the time counts from the last report that was answered", async () => {
  type Sent = { tick: number; text: string }; const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), sent: Sent[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!url.endsWith("/turn")) return Response.json({ id: "x" });
    sent.push({ tick: sim.tick, text: JSON.parse(String(init.body)).report }); return sent.length === 2 ? unusable("down")() : orders();
  }) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 5, wait: false });
  while (sent.length < 4 && sim.tick < 400) { d.tick(); sim.step(); await new Promise((ok) => setImmediate(ok)); if (sent.length === 1) d.brain.inbox = ["give up"]; }
  d.close(); const [a, b, c, e] = sent as [Sent, Sent, Sent, Sent], since = (r: Sent, from: Sent) => `(${Math.round((r.tick - from.tick) / 10)} s since the last one)`;
  expect([a, b, c, e].map((r) => r.text.includes('"give up"'))).toEqual([false, true, true, false]);
  expect(since(c, a)).not.toBe(since(c, b)); expect([b, c, e].map((r) => /\(\d+ s since the last one\)/.exec(r.text)?.[0])).toEqual([since(b, a), since(c, a), since(e, c)]);
});

test("one failure is only waited out, and the second in a row shows on the card", async () => {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), shown: string[] = []; let asked = 0;
  globalThis.fetch = (async (url: string) => (!url.endsWith("/turn") ? Response.json({ id: "x" }) : ++asked < 3 ? unusable("down")() : orders())) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false });
  for (let was = 0; asked < 4 && sim.tick < 300; ) { d.tick(); sim.step(); await new Promise((ok) => setImmediate(ok)); if (asked > was && !d.busy) { was = asked; shown.push(d.status); } }
  d.close(); expect(shown.slice(0, 3)).toEqual(["next report in 2 s", "no contact", "next report in 0 s"]);
});

test("a conversation is ended also when the page is left with the match", async () => {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), closed: object[] = [];
  globalThis.fetch = (async (url: string, { body, keepalive }: RequestInit) => { if (url.endsWith("/close")) closed.push({ ...JSON.parse(String(body)), keepalive }); return url.endsWith("/turn") ? orders() : Response.json({ id: "x" }); }) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false });
  while (!d.turns && sim.tick < 50) { d.tick(); sim.step(); await new Promise((ok) => setImmediate(ok)); }
  d.close(); expect(closed).toEqual([{ id: "x", keepalive: true }]); // without it the browser drops the request
});

/** An LLM player whose server answers its turns with these, and then with nothing to do. */
async function through(answers: (() => Response)[]) {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), reports: string[] = [], n = answers.length;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!url.endsWith("/turn")) return Response.json({ id: "x" });
    reports.push(JSON.parse(String(init.body)).report); return answers.shift()?.() ?? orders();
  }) as unknown as typeof fetch;
  const d = new LlmDriver(sim, 0, { model: "m", effort: "low", style: "", gap: 0, wait: false });
  for (let i = 0; i < 2000 && reports.length <= n; i++) { d.tick(); sim.step(); await new Promise((ok) => setImmediate(ok)); }
  d.close();
  return { reports, failed: reports.map((r) => /ORDERS THAT FAILED (.*)/.exec(r)?.[1] ?? ""), errors: d.log.filter((l) => l.kind === "error").map((l) => l.text) };
}
const orders = (...of: object[]) => Response.json({ reply: { plan: "", orders: of }, unread: [], ms: 1, costUsd: null }), castle = () => orders({ do: "build", what: "castle" }), unusable = (error: string) => () => Response.json({ error }, { status: 502 });

test("after several failures in a row the report says once that the last answer was not usable, before what else had failed", async () => {
  const blamed = (why: string) => `your last answer was not usable (${why}); build castle: no structure called "castle"`;
  const { failed } = await through([castle, unusable("one"), unusable("two"), unusable("two"), () => Response.json({ error: "gone" }, { status: 410 }), unusable("three"), orders]);
  expect(failed).toEqual(["", 'build castle: no structure called "castle"', blamed("one"), blamed("two"), blamed("two"), blamed("two"), blamed("three"), ""]);
});

describe("a server that breaks is not the model's fault, and the player reads what happened", () => {
  const page = (status: number) => () => new Response("<html>Something went wrong</html>", { status }), cut = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"reply":')); }, pull(c) { c.error(new TypeError("network error")); } }));
  test.each([["a page instead of an answer", page(500), "the server sent something that is no answer (HTTP 500)"], ["such a page from something between", page(502), "the server sent something that is no answer (HTTP 502)"], ["a connection that ends in the middle", cut, "the connection to the server broke off in the middle of an answer"], ["no connection at all", () => { throw new TypeError("Failed to fetch"); }, "Failed to fetch"], ["a turn that is still going on", () => Response.json({ error: "still thinking" }, { status: 409 }), "still thinking"]] as const)("%s", async (_, broken, says) => {
    const { failed, errors } = await through([castle, broken, broken]), still = 'build castle: no structure called "castle"';
    expect(failed).toEqual(["", still, still, still]); expect(errors).toEqual([says]);
  });
});
