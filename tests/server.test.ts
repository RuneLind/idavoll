import { afterAll, beforeAll, expect, test } from "bun:test";

let p: Bun.Subprocess<"ignore", "pipe", "inherit">, base = "";
beforeAll(async () => {
  p = Bun.spawn(["bun", "server/index.ts"], { cwd: import.meta.dir + "/..", env: { ...process.env, PORT: "0", LLM_PROVIDER: "cli" }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  const { value } = await p.stdout.getReader().read();
  base = /http:\/\/[^ ]+/.exec(new TextDecoder().decode(value))![0];
});
afterAll(() => p.kill());

const post = (path: string, headers: Record<string, string>, body: unknown = {}) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("serves the game", async () => {
  const html = await (await fetch(base)).text();
  expect(html).toContain("<title>Idavoll</title>");
  const js = /src="(\/[^"]+\.js)"/.exec(html)![1]!;
  expect((await fetch(base + js)).status).toBe(200);
});

test("other websites cannot spend LLM turns", async () => {
  const host = new URL(base).host;
  expect((await post("/api/llm/open", {})).status).toBe(403);
  expect((await post("/api/llm/open", { Origin: "http://evil.test" })).status).toBe(403);
  expect((await post("/api/llm/open", { Host: "evil.test", Origin: "http://evil.test" })).status).toBe(403); // DNS rebinding
  expect((await post("/api/llm/open", { Origin: `http://${host}` }, { model: "gpt", effort: "low", system: "x" })).status).toBe(400);
  expect((await post("/api/llm/turn", { Origin: `http://${host}` }, { id: "nope", report: "x" })).status).toBe(410);
});

test("with an API key each kind of model can answer what is asked of it, and nothing else", async () => {
  const forms: string[][] = [], api = Bun.serve({ port: 0, async fetch(req) {
    forms.push(Object.keys(((await req.json()) as any).output_config.format.schema.properties).sort());
    return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: '{"plan":"","orders":[]}' }], usage: { input_tokens: 1, output_tokens: 1 } });
  } });
  const s = Bun.spawn(["bun", "server/index.ts"], { cwd: import.meta.dir + "/..", env: { ...process.env, PORT: "0", LLM_PROVIDER: "api", ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: api.url.origin }, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  try {
    const { value } = await s.stdout.getReader().read(), at = /http:\/\/[^ ]+/.exec(new TextDecoder().decode(value))![0];
    const call = async (path: string, body: object) => (await fetch(`${at}/api/llm/${path}`, { method: "POST", headers: { "content-type": "application/json", Origin: at }, body: JSON.stringify(body) })).json() as Promise<any>;
    for (const form of ["one", "general", "council", "top", undefined]) { const { id } = await call("open", { model: "claude-haiku-5-5", effort: "low", system: "x", form }); expect((await call("turn", { id, report: "x" })).reply).toEqual({ plan: "", orders: [] }); }
    expect((await call("open", { model: "claude-haiku-5-5", effort: "low", system: "x", form: "toString" })).id).toBeUndefined();
  } finally { s.kill(); void api.stop(true); }
  const one = ["notes", "orders", "plan", "say"];
  expect(forms).toEqual([one, ["ask", "done", "notes", "orders", "plan", "re", "say"], ["ask", ...one], ["callOff", ...one, "tell"], one]);
});
