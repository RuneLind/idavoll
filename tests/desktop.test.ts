import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serverEnv, whyNot } from "../desktop/env.ts";
import { leaveInOrder } from "../desktop/leave.ts";

const server = join(import.meta.dir, "../server/index.ts");
/** The server as the app starts it, on a port that is free. */
async function start(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "idavoll-app-"));
  const p = Bun.spawn([process.execPath, server], { env: { ...process.env, PORT: "0", RECORDINGS: dir, ...env }, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  await p.stdout.getReader().read(); // it says where it is once it listens
  return { p, end: () => { p.kill(9); rmSync(dir, { recursive: true, force: true }); } };
}
const within = (p: Bun.Subprocess, ms: number) => Promise.race([p.exited, Bun.sleep(ms).then(() => "still there")]);

test("the server of the app stops when the app is gone", async () => {
  const { p, end } = await start({ STOP_WITH_STDIN: "1" });
  try {
    expect(await within(p, 300)).toBe("still there");
    p.stdin.end(); // what a crash of the app does too
    expect(await within(p, 3000)).toBe(0);
  } finally { end(); }
});

test("a server that somebody else starts does not mind if nobody writes to it", async () => {
  const { p, end } = await start({ STOP_WITH_STDIN: "" });
  try { p.stdin.end(); expect(await within(p, 700)).toBe("still there"); } finally { end(); }
});

test("the app tells its server where to look for claude and where recordings go", () => {
  const env = serverEnv({ PATH: "/usr/bin:/bin", HOST: "0.0.0.0", PORT: "1", LLM_PROVIDER: "cli" }, "/Users/x", "/Users/x/data", 4748);
  expect(env.PATH!.split(":").slice(0, 2)).toEqual(["/usr/bin", "/bin"]);
  expect(env.PATH!.split(":")).toContain("/Users/x/.local/bin");
  expect(env).toMatchObject({ HOST: "127.0.0.1", PORT: "4748", RECORDINGS: "/Users/x/data/recordings", STOP_WITH_STDIN: "1", LLM_PROVIDER: "cli" });
  expect(serverEnv({ RECORDINGS: "/mine" }, "/h", "/d", 1).RECORDINGS).toBe("/mine");
});

test("why the server did not start is said without the code around it", async () => {
  const taken = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }), port = taken.port!;
  try {
    const p = Bun.spawn([process.execPath, server], { env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" }, stdin: "ignore", stdout: "ignore", stderr: "pipe" });
    const said = await new Response(p.stderr).text();
    expect(whyNot(said, port, await p.exited)).toBe(`Something else on this Mac uses port ${port}. Close it, and open Idavoll again.`);
  } finally { void taken.stop(true); }
  expect(whyNot("12 | let a=1;\nerror: no room on the disk\n  at x:1", 1, 1)).toBe("no room on the disk");
  expect(whyNot("", 1, null)).toBe("The game's server ended at once (stopped).");
});

/** Something that stops when its stdin ends, as the server does. */
const child = () => spawn("/bin/cat", [], { stdio: ["pipe", "ignore", "ignore"] });

test("a page that has stopped answering does not keep the app and its server open", async () => {
  const c = child();
  try {
    const left = leaveInOrder(() => new Promise(() => {}), { size: 0 }, c, { page: 200, server: 1000 }).then(() => "left");
    expect(await Promise.race([left, Bun.sleep(1500).then(() => "still there")])).toBe("left");
    expect(c.exitCode).toBe(0);
  } finally { c.kill("SIGKILL"); }
});

test("the server stays until the last piece of a recording has arrived", async () => {
  const c = child(), sending = new Set([1]);
  try {
    const left = leaveInOrder(async () => {}, sending, c, { page: 3000, server: 1000 });
    await Bun.sleep(400);
    expect(c.exitCode).toBeNull();
    sending.clear();
    await left;
    expect(c.exitCode).toBe(0);
  } finally { c.kill("SIGKILL"); }
});

test("the app also leaves when nothing goes as it should: the page cannot go, a piece never arrives, and the server does not stop", async () => {
  const c = spawn("/bin/sleep", ["30"], { stdio: ["pipe", "ignore", "ignore"] }), gone = new Promise((ok) => c.once("exit", (_, signal) => ok(signal)));
  try {
    const left = leaveInOrder(() => Promise.reject(new Error("no page")), { size: 1 }, c, { page: 200, server: 200 }).then(() => "left", (e) => e);
    expect(await Promise.race([left, Bun.sleep(1500).then(() => "still there")])).toBe("left");
    expect(await Promise.race([gone, Bun.sleep(1000).then(() => "still there")])).toBe("SIGKILL");
  } finally { c.kill("SIGKILL"); }
});
