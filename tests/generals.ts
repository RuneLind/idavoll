/** Matches with generals, recorded by the real classes. The answers are written here, so they come out the same each time. */
import { LlmCommander } from "../src/llm/commander.ts";
import { parseReply, type Unread } from "../src/llm/schema.ts";
import type { Contestant, Seat } from "../src/record/log.ts";
import { Recorder } from "../src/record/recorder.ts";
import type { DefId } from "../src/sim/defs.ts";
import { Sim } from "../src/sim/sim.ts";

const SONNET = "claude-sonnet-5-6", OPUS = "claude-opus-5-6";
export const GENERALS = [{ role: "economy", name: "Njord", model: SONNET, effort: "low" }, { role: "scouting", name: "Bragi", model: "claude-haiku-5-5", effort: "low" }, { role: "war", name: "Tyr", model: OPUS, effort: "medium" }];
export const PERSON: Contestant = { name: "You", who: "person", incomeMul: 1, generals: GENERALS }, MODEL: Contestant = { name: "Opus 5.6", who: "model", model: OPUS, effort: "low", gap: 5, style: "", incomeMul: 1 };
export const LED: Contestant = { ...MODEL, generals: GENERALS }, UNLED: Contestant = { name: "Three generals", who: "model", incomeMul: 1, generals: GENERALS };

/** A match with some units on each side, and models that answer when they are told to. */
export function stage(players: Contestant[]) {
  const sim = new Sim(7, players), put = (def: DefId, side: number, dx: number, dz: number) => { const b = sim.commander(side)!, to = side ? -1 : 1; return sim.spawn(def, side, b.x + dx * to, b.z + dz * to, 1); };
  const units = [0, 1].map((side) => ({ jarl: sim.commander(side)!, factory: put("land_factory", side, 110, 0), brokk: put("engineer", side, 0, 60), scout: put("scout", side, 60, 60), tank: put("tank", side, 90, 90) })) as [Record<"jarl" | "factory" | "brokk" | "scout" | "tank", ReturnType<typeof put>>, Record<"jarl" | "factory" | "brokk" | "scout" | "tank", ReturnType<typeof put>>];
  const rec = new Recorder(sim, { version: "test", seed: 7, wait: false, players });
  /** The match goes on to that tick. */
  const until = (tick: number) => { while (sim.tick < tick) { sim.step(); rec.note(); sim.fx.length = 0; } };
  const model = (who: Seat) => {
    const c = new LlmCommander(sim, who.side, who.role);
    let ready: (() => void) | undefined;
    rec.brief(who, `You are ${who.role ?? "the commander"}.`);
    return {
      report() { const text = c.report(); rec.report(who, c.turn, text); },
      answers(answer: object) {
        const text = JSON.stringify(answer), unread: Unread[] = [], reply = parseReply(text, unread);
        rec.answer(who, c.turn, { text, ms: 1500, inTokens: 1000, outTokens: 50, costUsd: 0.01 });
        ready = () => { c.execute(reply, unread); rec.orders(who, c.turn, c.outcomes, unread); };
      },
      obeys() { ready!(); },
      fails(why: string) { rec.failed(who, c.turn, why, { ms: 900, costUsd: 0.002 }); },
    };
  };
  return { sim, rec, units, until, model, log: () => new TextDecoder().decode(rec.log.from()) };
}

/** You with three generals against Opus. At 0:01 all four get their first report, and at 0:02 all first orders are carried out. */
export function person() {
  const s = stage([PERSON, MODEL]), { sim, rec, until } = s, { jarl, factory, brokk, scout, tank } = s.units[0], foe = s.units[1];
  const [njord, bragi, tyr, opus] = [{ side: 0, role: "economy" }, { side: 0, role: "scouting" }, { side: 0, role: "war" }, { side: 1 }].map(s.model) as [ReturnType<typeof s.model>, ReturnType<typeof s.model>, ReturnType<typeof s.model>, ReturnType<typeof s.model>];
  const all = [njord, bragi, tyr, opus], to = (role: string) => ({ side: 0, role });
  until(5);
  rec.said(to("economy"), "take the north", { by: "lead", n: 1 });
  until(10);
  for (const m of all) m.report();
  until(20);
  njord.answers({ plan: "power first", say: "On my way north.", orders: [{ do: "build", who: `#${brokk.id}`, what: "solar", where: "home" }, { do: "build", what: "castle", where: "home" }], ask: [{ to: "Tyr", text: "one engineer, please" }, { to: "Heimdall", text: "watch the gate" }] });
  bragi.answers({ plan: "look around", orders: [{ do: "move", who: `#${scout.id}`, where: "H8" }], ask: { to: "war", text: "a scout" }, done: "none yet" });
  tyr.answers({ plan: "tanks", notes: "two so far", orders: [{ do: "produce", who: `#${factory.id}`, what: "tank", count: 2 }, { do: "attack", who: `#${tank.id}`, where: "H8" }] });
  opus.answers({ plan: "build up", say: "Hello there.", orders: [{ do: "build", who: `#${foe.jarl.id}`, what: "solar", where: "home" }] });
  for (const m of all) m.obeys();
  rec.said(to("war"), "one engineer, please", { by: "economy" });
  until(30);
  sim.issue(0, { c: "stop", units: [tank.id] }); // the person's own hand
  rec.said(to("war"), "hold the line", { by: "lead", n: 1 });
  rec.said(to("war"), "how many tanks have we?", { by: "lead", n: 2 });
  rec.said(to("scouting"), "find their base", { by: "lead", n: 1 });
  rec.said({ side: 1 }, "give up");
  until(40);
  sim.issue(0, { c: "order", units: [jarl.id], order: { t: "move", x: jarl.x, z: jarl.z } }, { rule: "the Jarl may not go far from home", role: "economy" });
  for (const m of all) m.report();
  until(55);
  njord.answers({ plan: "the north is ours", say: "The north is taken.", orders: [], done: [1, "7"] });
  tyr.fails("no answer within 90 s");
  opus.answers({ plan: "", orders: [] });
  njord.obeys(); opus.obeys();
  rec.settled(to("economy"), 1, "done");
  until(60);
  rec.settled(to("war"), 1, "calledOff");
  rec.settled(to("war"), 2, "answered");
  rec.settled(to("scouting"), 1, "pushedOut");
  until(70);
  tyr.report();
  until(80);
  tyr.answers({ plan: "too late", orders: [{ do: "stop", who: `#${tank.id}` }] }); // and Bragi has not answered since 0:04
  rec.said(to("economy"), "well done", { by: "lead", n: 2 });
  until(85);
  rec.close();
  return s;
}

/** Opus with three generals under it against three generals with nobody over them. Each of the seven takes one turn, all in the same tick. */
export function staffs() {
  const s = stage([LED, UNLED]), { rec, until } = s, seats: Seat[] = [{ side: 0 }, ...[0, 1].flatMap((side) => GENERALS.map(({ role }) => ({ side, role })))], all = seats.map((who) => ({ ...who, m: s.model(who) }));
  until(10);
  for (const { m } of all) m.report();
  until(20);
  for (const { side, role, m } of all) {
    const u = s.units[side]!, orders = role === undefined ? [] : [{ do: role === "war" ? "stop" : "move", who: `#${(role === "economy" ? u.brokk : role === "scouting" ? u.scout : u.tank).id}`, where: "H8" }];
    m.answers({ plan: `${role ?? "lead"} of ${side}`, say: "All is well.", orders });
    m.obeys();
  }
  rec.said({ side: 0, role: "war" }, "go for their extractors", { by: "lead", n: 1 });
  rec.said({ side: 0 }, "All is well.", { by: "war" });
  rec.said({ side: 0 }, "you will lose");
  rec.said({ side: 1, role: "war" }, "cover me", { by: "scouting" });
  until(30);
  for (const { m } of all) m.report();
  until(35);
  rec.close();
  return s;
}
