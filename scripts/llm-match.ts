/**
 * Headless match: a real LLM against the scripted AI, or two LLMs, each of them alone or with generals.
 *   bun scripts/llm-match.ts --a claude-opus-5-6 --b normal --seed 7 --minutes 10 --gap 5
 *   bun scripts/llm-match.ts --a claude-opus-5-6 --a-generals claude-haiku-5-5 --b nobody --b-generals claude-sonnet-5-6
 *   bun scripts/llm-match.ts --size large
 * A side is a model from MODELS in server/providers.ts, or easy, normal or hard.
 * --gap is the least number of game seconds between two reports: 5 for a model alone and 10 for one with generals, unless it is given. 0 sends the next one as soon as the model has answered.
 * --a-generals and --b-generals give the model of a side its generals: one model for all three, or economy=claude-haiku-5-5,war=claude-sonnet-5-6.
 * With all three generals the side can be "nobody": then they agree among themselves, and --gap is not for them.
 * --size is normal (the default) or large. Without --minutes a match ends after 12 minutes, or 25 on a large map.
 * --effort is low (the default), medium or high, for every model in the match. -v prints every turn.
 * The match clock advances by the time each answer really took, so slow models pay for it.
 * Every match is recorded under recordings/, see src/record/log.ts.
 */
import { SkirmishAI, levelIncome, type Level } from "../src/ai/skirmish.ts";
import type { Conversation, Open } from "../src/llm/conversation.ts";
import { ROLES } from "../src/llm/role.ts";
import type { TurnInfo, TurnResult } from "../src/llm/schema.ts";
import { ModelSide } from "../src/llm/top.ts";
import { Folder, ToFolder } from "../src/record/folder.ts";
import { seatKey, type Contestant, type GeneralInfo, type Seat } from "../src/record/log.ts";
import { Recorder } from "../src/record/recorder.ts";
import { SIZES, USUAL, isSize } from "../src/sim/defs.ts";
import { Sim } from "../src/sim/sim.ts";
import { EFFORTS, MODELS, pickProvider, type Effort, type Model, type Session } from "../server/providers.ts";
import { version } from "../server/version.ts";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] ?? "" : d; };
const seed = Number(arg("seed", "7")), size = arg("size", USUAL), verbose = process.argv.includes("-v"), gapOf = (s: { generals: unknown[] }) => Number(arg("gap", s.generals.length ? "10" : "5"));
if (!isSize(size)) throw new Error("size: " + Object.keys(SIZES).join(" "));
const limit = Number(arg("minutes", String(SIZES[size].minutes))) * 600;
const effort = arg("effort", "low") as Effort;
if (!EFFORTS.includes(effort)) throw new Error("effort: " + EFFORTS.join(" "));
const LEVELS = ["easy", "normal", "hard"], isModel = (s: string): s is Model => (MODELS as readonly string[]).includes(s);

/** One side as it was asked for: a script, or a model and its generals, or only these. */
function chosen(letter: string, usual: string): { name: string; model?: Model; level?: Level; generals: GeneralInfo[] } {
  const who = arg(letter, usual), given = arg(`${letter}-generals`, ""), alone = !given && who !== "nobody";
  if (!isModel(who) && who !== "nobody" && !LEVELS.includes(who)) throw new Error(`no player "${who}". Choose from: ${LEVELS.join(" ")} ${MODELS.join(" ")}, or nobody with --${letter}-generals`);
  if (!isModel(who) && alone) return { name: who, level: who as Level, generals: [] };
  if (LEVELS.includes(who)) throw new Error(`--${letter}-generals: "${who}" is a script, and only a model or nobody has generals`);
  const by = new Map<string, string>(given.includes("=") ? given.split(",").map((one) => one.split("=").map((v) => v.trim()) as [string, string]) : given ? ROLES.map((r) => [r.id, given]) : []);
  for (const [role, model] of by) if (!ROLES.some((r) => r.id === role) || !isModel(model)) throw new Error(`--${letter}-generals: "${role}=${model}" cannot be read. Write one model for all three, or ${ROLES.map((r) => r.id).join(", ")}, each with = and a model. The models are ${MODELS.join(" ")}`);
  if (who === "nobody" && by.size < ROLES.length) throw new Error(`--${letter} nobody: that needs all three generals in --${letter}-generals`);
  const generals = ROLES.flatMap((r) => (by.has(r.id) ? [{ role: r.id, name: r.name, model: by.get(r.id)!, effort }] : []));
  return isModel(who) ? { name: generals.length ? `${who} with generals` : who, model: who, generals } : { name: "Three generals", generals };
}
const sides = [chosen("a", "claude-opus-5-6"), chosen("b", "normal")];
const provider = pickProvider();
if (!provider) throw new Error("no LLM available");

const income = (s: (typeof sides)[number]) => (s.level ? levelIncome(s.level) : 1);
const sim = new Sim(seed, sides.map((s) => ({ name: s.name, incomeMul: income(s) })), size);
const rec = new Recorder(sim, { version: version(), seed, wait: false, players: sides.map((s): Contestant => ({ name: s.name, who: s.level ? "script" : "model", incomeMul: income(s), ...(s.level ? { level: s.level } : { ...(s.model && { model: s.model, effort, gap: gapOf(s) }), style: "", ...(s.generals.length && { generals: s.generals }) }) })) });
const disk = new ToFolder(rec, Folder.make(seed, sides.map((s) => s.name), undefined, undefined, undefined, sim.map.size.name), (why) => console.log(`cannot save the recording: ${why}. The match goes on, and I keep trying`));

/** What one model has done, and how many reports it has had. */
interface Tally { name: string; reports: number; turns: number; ms: number; fails: number; orders: number; rejected: number; out: number; cost: number; last?: TurnResult; error?: unknown }
const tallies = new Map<string, Tally>();
/** Answers that are here, and turns that failed. Each counts from the tick at which it would have come if the match had not stood still. */
let early: { seat: Seat; turn: number; due: number; got?: TurnResult; error?: unknown; go(): void }[] = [];
const thinking = new Set<Promise<unknown>>();
const open: Open = async ({ model, effort, form }, system, seat) => {
  const t = tallies.get(seatKey(seat))!, failed = (error: unknown) => { t.fails++; t.error = error; if (verbose || t.fails < 4) console.log(`turn failed: ${t.name}: ${String(error).slice(0, 200)}`); throw error; };
  let session: Session;
  try { session = provider.open({ model: model as Model, effort: effort as Effort, system, form }); } catch (error) { return failed(error); }
  return { close: () => session.close(), async turn(report) {
    const turn = ++t.reports, asked = sim.tick, began = performance.now(), answer = session.turn(report).then((got) => ({ got, error: undefined }), (error: unknown) => ({ got: undefined, error }));
    thinking.add(answer);
    const { got, error } = await answer, ms = got?.ms ?? (error as { turn?: Partial<TurnInfo> }).turn?.ms ?? performance.now() - began;
    thinking.delete(answer);
    await new Promise<void>((go) => early.push({ seat, turn, due: asked + Math.round(ms / 100), got, error, go }));
    if (got) { t.turns++; t.ms += got.ms; t.out += got.outTokens; t.cost += got.costUsd ?? 0; t.last = got; return got; }
    return failed(error);
  } };
};
const script = sides.flatMap((s, i) => (s.level ? [new SkirmishAI(sim, i, s.level)] : []));
const models = sides.flatMap((s, i) => (s.level ? [] : [new ModelSide(sim, i, { model: s.model, effort, style: "", gap: gapOf(s), wait: false, generals: s.generals }, rec, open)]));
/** What each model carried out last. */
const seen = new Map<Conversation, unknown>();
for (const side of models) for (const m of side.models) { const s = sides[side.side]!, g = side.staff?.generals.find((v) => v === m); tallies.set(seatKey(m), { name: !s.generals.length ? s.name : `${s.name}, ${g ? `${g.post.name} (${s.generals.find((v) => v.role === g.role)!.model})` : "top general"}`, reports: 0, turns: 0, ms: 0, fails: 0, orders: 0, rejected: 0, out: 0, cost: 0 }); seen.set(m, m.brain.outcomes); }
/** The last line of the talk on each side that has been printed. */
const printed = models.map((): unknown => undefined);

/** Counts and prints the answers that have just been carried out. */
function carriedOut(): void {
  for (const m of seen.keys()) {
    const { outcomes, failed } = m.brain, t = tallies.get(seatKey(m))!;
    if (outcomes === seen.get(m)) continue;
    seen.set(m, outcomes);
    const { reply, ms } = t.last!;
    t.orders += reply.orders.length; t.rejected += outcomes.filter((o) => o.got !== "taken" && o.got !== "part").length;
    if (verbose) console.log(`${failed.length ? `    REJECTED ${failed.join(" | ")}\n` : ""}${(sim.time / 60).toFixed(1)}m ${t.name} ${ms}ms | ${reply.plan}\n    ${reply.orders.map((o) => JSON.stringify(o)).join(" | ")}${reply.say ? `\n    says: ${reply.say}` : ""}`);
  }
  if (verbose) models.forEach(({ staff, side }, i) => { const log = staff?.log ?? []; for (const l of log.slice(log.findIndex((v) => v === printed[i]) + 1)) console.log(`    ${sides[side]!.name}: ${l.kind} ${l.who}: ${l.text}`); printed[i] = log.at(-1); });
}
const settle = () => new Promise((ok) => setImmediate(ok));
/** Whoever is asked has answered. */
const answered = async () => { await settle(); while (thinking.size) { await Promise.all(thinking); await settle(); } };
/** Hands over what has come by now, so that it is carried out at the next tick. A model that fails all the time ends the match, and one that cannot be started does so at once. */
const arrive = async () => { const now = early.filter((e) => e.due <= sim.tick); early = early.filter((e) => e.due > sim.tick); for (const e of now) e.go(); if (now.length) await settle(); for (const t of tallies.values()) if (t.fails > 12 || (t.fails && !t.reports)) throw t.error; };

/** The match stops here. All there is of it is saved, also the answers that would have come later. */
const stop = (how: "left" | "limit") => {
  for (const { seat, turn, due, got, error } of early.splice(0)) { if (got) rec.answer(seat, turn, got, due); else rec.failed(seat, turn, String(error), (error as { turn?: Partial<TurnInfo> }).turn, due); }
  for (const m of models) m.close();
  if (how === "limit") rec.end(how);
  rec.close(); disk.save();
};
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) process.on(signal, () => { stop("left"); console.log(disk.verdict()); process.exit(code); });

try { while (!sim.over && sim.tick < limit) {
  for (const m of models) m.tick();
  carriedOut();
  for (const s of script) s.tick();
  await answered();
  await arrive();
  sim.step();
  rec.note();
  sim.fx.length = 0;
  await arrive();
  if (sim.tick % 50 === 0) disk.save();
  if (sim.tick % 1200 === 0) console.log(`${sim.tick / 600} min  ` + sim.players.map((p) => `${p.name}: +${p.incM.toFixed(0)}M +${p.incE.toFixed(0)}E ${p.count} units, killed ${p.stats.killed}, lost ${p.stats.lost}`).join("  |  "));
} } catch (e) { stop("left"); console.log(disk.verdict()); throw e; }
stop("limit");
console.log(sim.over ? `WINNER ${sides[sim.over.winner]?.name ?? "nobody"} after ${(sim.time / 60).toFixed(1)} min` : `no winner after ${(sim.time / 60).toFixed(1)} min`);
for (const s of tallies.values()) console.log(`${s.name}: ${s.turns} turns, ${(s.ms / Math.max(1, s.turns) / 1000).toFixed(1)} s each, ${Math.round(s.out / Math.max(1, s.turns))} tokens out, ${s.orders} orders (${s.rejected} rejected), ${s.fails} failed turns, $${s.cost.toFixed(2)}`);
console.log(disk.verdict());
process.exit(0);
