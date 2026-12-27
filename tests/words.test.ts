import { describe, expect, test } from "bun:test";
import { LlmCommander, type Part } from "../src/llm/commander.ts";
import { ROLES } from "../src/llm/role.ts";
import { parseReply } from "../src/llm/schema.ts";
import { Sim, type Unit } from "../src/sim/sim.ts";

const OTHERS = "not yours to order", FOLLOWS = "follows your commander now";
/** A side with two of each, one general, and what it reads when it moves `who`. */
function stage(leader: "one model" | "economy" | "scouting" | "war" | "a top general over the other two" , has: "units" | "none" | "taken" = "units") {
  const sim = new Sim(7, [{ name: "A" }, { name: "B" }]), jarl = sim.commander(0)!, put = (def: "scout" | "tank" | "engineer", n: number) => sim.spawn(def, 0, jarl.x + 40 * n, jarl.z + 60, 1);
  const us = { jarl, scout: put("scout", 1), scout2: put("scout", 2), tank: put("tank", 3), tank2: put("tank", 4), brokk: put("engineer", 5) }, all = Object.entries(us) as [string, Unit][], role = ROLES.find((r) => r.id === leader);
  const leads = (u: Unit) => (role ? role.owns(u) : ROLES.find((r) => r.id === "war")!.owns(u)), taken = new Set<number>();
  if (has === "taken") for (const [, u] of all) if (leads(u)) taken.add(u.id);
  if (has === "none") for (const [, u] of all) if (leads(u)) u.dead = true;
  const part = { leads, bar: (u: Unit) => (!leads(u) ? OTHERS : taken.has(u.id) ? FOLLOWS : null), fights: true, builds: false, more: () => [] } as Part, c = new LlmCommander(sim, 0, role?.id, leader === "one model" ? undefined : part);
  const say = (order: object) => { for (const [, u] of all) u.orders = []; c.report(); c.execute(parseReply(JSON.stringify({ plan: "", orders: [order] }))); return { got: all.filter(([, u]) => u.orders.length).map(([n]) => n), told: c.failed.map((p) => p.replace(/^.*?: /, "")) }; };
  return { c, us, say, go: (who: string) => { const { got, told } = say({ do: "move", who, where: "H8" }); return told.length ? told.join("; ") : got.join(" "); } };
}
const EVERY = "scout scout2 tank tank2", nobody = (w: string) => `you have nobody in "${w}" now`;

describe("a word for units", () => {
  // who, reserve and army (and all), idle, builders (and engineers)
  const TABLE = [
    ["one model", EVERY, "jarl brokk", "brokk"],
    ["economy", nobody, "jarl brokk", "brokk"],
    ["scouting", "scout scout2", nobody, nobody],
    ["war", "tank tank2", nobody, nobody],
    ["a top general over the other two", "tank tank2", nobody, nobody],
  ] as const;
  for (const [who, fighters, idle, builders] of TABLE) for (const [words, want] of [[["reserve", "army", "all", "Reserve", " ARMY "], fighters], [["idle", "Idle"], idle], [["builders", "engineers"], builders]] as const) for (const w of words)
    test(`${JSON.stringify(w)} of ${who} is only what it leads`, () => expect(stage(who).go(w)).toBe(typeof want === "string" ? want : want(w)));
  for (const who of ["economy", "scouting", "war", "a top general over the other two"] as const) for (const w of ["reserve", "army", "idle", "builders", "reserve, idle"])
    test(`${JSON.stringify(w)} of ${who} that has lost all it led names nobody, and no unit of the others`, () => expect(stage(who, "none").go(w)).toBe(nobody(w)));
  test("of units that follow the person now says that, and of no others", () => {
    const { go, us } = stage("war", "taken"), why = `refused by #${us.tank.id}, #${us.tank2.id}: ${FOLLOWS}`; for (const w of ["reserve", "army"]) expect(go(w)).toBe(why);
    const n = stage("economy", "taken"); expect([n.go("builders"), n.go("idle")]).toEqual([`refused by #${n.us.brokk.id}: ${FOLLOWS}`, `refused by #${n.us.jarl.id}, #${n.us.brokk.id}: ${FOLLOWS}`]);
  });
  test("beside an id of somebody else's unit gives the order to its own, and tells of the other", () => { const { say, us } = stage("scouting"); expect(say({ do: "move", who: `reserve, #${us.tank.id}`, where: "H8" })).toEqual({ got: ["scout", "scout2"], told: [`refused by #${us.tank.id}: ${OTHERS}`] }); });
  test("a unit named by its number, or a builder by its type, still says that it is not its own", () => { const { go, us } = stage("scouting"); expect([go(`#${us.tank.id}`), go("commander"), go("engineer")]).toEqual([us.tank, us.jarl, us.brokk].map((u) => `refused by #${u.id}: ${OTHERS}`)); });
  test("beside a name that is nobody's, and one where it has units that cannot do it, is as before", () => { const { go, say } = stage("scouting", "none"), w = stage("war"); expect(go("reserve, gamma")).toBe('nobody matches "reserve, gamma"'); expect(go("idle army")).toBe('nobody matches "idle army"'); expect(go("gamma")).toBe('nobody matches "gamma"'); expect(w.say({ do: "assist", who: "army", what: "#1" }).told).toEqual(['nobody matches "army"']); expect(say({ do: "build", what: "fusion", who: "idle", where: "home" }).told[0]).toStartWith('you have nobody in "idle" now, and only a commander_2 or an engineer_2 can start a fusion'); });
  test("a squad is made of its own units only, also when it names none", () => { const { c, us, say } = stage("scouting"); expect(say({ do: "squad", what: "west" }).told).toEqual([]); expect([...c.squads.get("west")!]).toEqual([us.scout.id, us.scout2.id]); expect(stage("scouting", "none").say({ do: "squad", what: "west" }).told).toEqual([nobody("reserve")]); });
  test("one model that has nobody reads what it always read", () => { const { go, us } = stage("one model"); us.scout.dead = us.scout2.dead = us.tank.dead = us.tank2.dead = true; expect(go("reserve")).toBe('nobody matches "reserve"'); });
});

describe("a # that no number follows is as if it were not there", () => {
  for (const who of ["one model", "war"] as const) {
    const own = who === "war" ? "tank tank2" : EVERY;
    for (const w of ["#reserve", "#Reserve", "# army", "##reserve", "#reserve, #army"]) test(`${w} of ${who}`, () => expect(stage(who).go(w)).toBe(own));
    test(`for a squad of ${who}, where it is made and where it is named`, () => {
      for (const [made, named] of [["#west", "west"], ["west", "#west"], ["#west", "#west"], ["#scout_reserve", "scout_reserve"], ["#alpha2", "#alpha2"]] as const) { const { c, say, go } = stage(who); expect(say({ do: "squad", who: "#reserve", what: made }).told).toEqual([]); expect([...c.squads.keys()]).toEqual([made.replace("#", "")]); expect(go(named)).toBe(own); }
    });
    test(`and one before a number is still an id, for ${who}`, () => { const { go, us } = stage(who); expect([go(`#${us.tank.id}`), go(`#${us.tank.id}, #reserve`), go("#999")]).toEqual(["tank", own, 'nobody matches "#999"']); });
  }
  test("in a place, a type and a builder's type too", () => {
    const { say, us } = stage("one model"), want = us.tank.x; expect(say({ do: "move", who: "#commander", where: "#H8" })).toEqual({ got: ["jarl"], told: [] }); expect(us.jarl.orders[0]).toMatchObject({ t: "move" });
    expect(say({ do: "build", who: "#engineer", what: "#solar", where: "#home" })).toEqual({ got: ["brokk"], told: [] }); expect(us.tank.x).toBe(want);
    const { c, say: tell, us: u } = stage("one model"); expect(tell({ do: "squad", who: "army", type: "#tank", what: "west" }).told).toEqual([]); expect([...c.squads.get("west")!]).toEqual([u.tank.id, u.tank2.id]);
  });
  test("what the recording keeps is what the model wrote", () => { const { c, say } = stage("one model"); say({ do: "move", who: "#reserve", where: "H8" }); expect(c.outcomes[0]!.order.who).toBe("#reserve"); });
});
