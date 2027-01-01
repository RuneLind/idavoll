import { describe, expect, test } from "bun:test";
import { LlmCommander, type Part } from "../src/llm/commander.ts";
import { ROLES } from "../src/llm/role.ts";
import { parseReply } from "../src/llm/schema.ts";
import { DEFS, DEF_IDS, type DefId } from "../src/sim/defs.ts";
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
  test("beside a name that is nobody's, and one where it has units that cannot do it, is as before", () => { const { go, say } = stage("scouting", "none"), w = stage("war"); expect(go("reserve, gamma")).toBe('nobody matches "reserve, gamma"'); expect(go("idle army")).toBe('nobody matches "idle army"'); expect(go("gamma")).toBe('nobody matches "gamma"'); expect(w.say({ do: "assist", who: "army", what: "#1" }).told).toEqual(['nobody matches "army"']); expect(say({ do: "build", what: "fusion", who: "idle", where: "home" }).told[0]).toStartWith('you have nobody in "idle" now, and only a commander_2, an engineer_2 or an eir can start a fusion'); });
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

describe("the name of a type of unit", () => {
  const forms = (one: string, more = `${one}s`) => [one, more, `my ${more}`, `all ${more}`, `all my ${more}`, one.toUpperCase(), ` ${more[0]!.toUpperCase()}${more.slice(1)} `, `#${more}`];
  /** What a type is called, whose units those are, and which general leads them. */
  const TYPES: [string[], string, "economy" | "scouting" | "war"][] = [[forms("scout"), "scout scout2", "scouting"], [forms("Ratatosk"), "scout scout2", "scouting"], [forms("tank"), "tank tank2", "war"], [forms("Huskarl"), "tank tank2", "war"], [["my engineer", "all engineers", "my builders", "all Brokks"], "brokk", "economy"], [["my commander", "my Jarl", "all Jarls"], "jarl", "economy"]];
  for (const [names, units, leads] of TYPES) for (const w of names) test(`${JSON.stringify(w)} means all units of that type that one may order`, () => {
    for (const who of ["one model", leads] as const) { const { c, go } = stage(who); expect([who, go(w)]).toEqual([who, units]); expect(c.outcomes[0]).toEqual({ order: { do: "move", who: w, where: "H8" }, got: "taken" }); }
    if (!/(builders|engineers)$/.test(w)) // those are only ever one's own
    for (const has of ["units", "none"] as const) for (const who of ["economy", "scouting", "war"] as const) if (who !== leads) { const s = stage(who, has); if (has === "none") for (const u of Object.values(s.us)) u.dead = true; expect([who, has, s.go(w)]).toEqual([who, has, `refused by "${w.trim().replace("#", "")}": ${OTHERS}`]); }
    const none = stage(leads, "none"); expect(none.go(w)).toBe(nobody(w.replace("#", ""))); const alone = stage("one model"); for (const u of Object.values(alone.us)) u.dead = true; expect(alone.go(w)).toBe(`nobody matches "${w.replace("#", "")}"`);
  });
  test("is understood for each there is, by its id and by the name a player sees, and an upgraded one goes with the others", () => {
    for (const def of DEF_IDS) for (const name of [def, DEFS[def].name]) for (const w of [name, `my ${name}s`]) { const { c, us } = stage("one model"), u = c["sim"].spawn(def, 0, us.jarl.x + 200, us.jarl.z + 90, 1); c.execute(parseReply(JSON.stringify({ plan: "", orders: [{ do: "stop", who: w }] }))); expect([w, c.failed.join().includes("nobody matches")]).toEqual([w, false]); expect(c["who"](w)).toContain(u); }
    for (const [w, def] of [["mexes", "mex_2"], ["land factories", "land_factory_2"], ["radars", "radar_2"], ["my Jarl", "commander_2"], ["my High Jarl", "commander_2"], ["Vor", "mobile_radar"], ["Vors", "mobile_radar"]] as [string, DefId][]) { const { c, us } = stage("one model"), u = c["sim"].spawn(def, 0, us.jarl.x + 200, us.jarl.z + 90, 1); if (def === "commander_2") us.jarl.dead = true; expect([w, c["who"](w)]).toEqual([w, [u]]); }
  });
  test("comes after a squad with that name, which can still be made", () => {
    for (const who of ["one model", "scouting"] as const) { const { c, us, say, go } = stage(who); expect(say({ do: "squad", who: `#${us.scout.id}`, what: "scouts" }).told).toEqual([]); expect([...c.squads.keys()]).toEqual(["scouts"]); for (const w of ["scouts", "my scouts", "all scouts", "Scouts"]) expect([w, go(w)]).toEqual([w, "scout"]); expect(go("scout")).toBe("scout scout2"); }
  });
  test("fills a squad, and counts", () => { const { c, us, say } = stage("one model"); expect(say({ do: "squad", who: "tanks", what: "west", count: 1 }).told).toEqual([]); expect([...c.squads.get("west")!]).toEqual([us.tank.id]); });
  test("beside others that mean nobody: those it has go, and each of the rest is told", () => {
    const g = stage("scouting"), m = stage("one model"); expect(g.say({ do: "move", who: "scouts, tanks", where: "H8" })).toEqual({ got: ["scout", "scout2"], told: [`refused by "tanks": ${OTHERS}`] });
    expect(m.go("scouts and tanks")).toBe("scout scout2 tank tank2"); expect(m.c.outcomes[0]!.why).toBeUndefined(); expect(m.go("my scouts, gamma")).toBe("scout scout2"); expect(m.c.outcomes[0]!.why).toBe('matched nobody: "gamma"'); expect(m.go("scouts, #999")).toBe("scout scout2");
  });
  test("beside others, when it has none of them, is kept as one that matched nobody, and the model reads nothing of it", () => {
    for (const who of ["one model", "war"] as const) for (const [w, none] of [["tanks, raiders", "raiders"], ["raiders and tanks", "raiders"], ["my raiders & all my tanks", "my raiders"], ["tanks, engineers", "engineers"], ["idle, tanks", "idle"], ["tanks, raiders, gamma", "gamma|raiders"]] as const) {
      const { c, us, go } = stage(who); us.brokk.dead = true; us.jarl.def = us.tank.def; /* so nobody is idle */ expect([who, w, go(w)]).toEqual([who, w, "jarl tank tank2"]);
      expect([who, w, c.outcomes[0]!.got, c.outcomes[0]!.why]).toEqual([who, w, "taken", `matched nobody: ${none.split("|").map((n) => `"${n}"`).join(", ")}`]);
    }
  });
  test("changes no order that was taken before", () => {
    const { c, us, go, say } = stage("one model"); say({ do: "squad", who: `#${us.tank.id}`, what: "alpha" }); expect(go("alpha, scouts")).toBe("tank"); expect(c.outcomes[0]!.why).toBe('matched nobody: "scouts"');
    c["sim"].players[0]!.energy = 1000; const foe = c["sim"].spawn("tank", 1, us.jarl.x + 60, us.jarl.z, 1); c["sim"].step(); expect(say({ do: "overcharge", who: "tanks", what: `#${foe.id}` }).told).toEqual([]); expect(c.outcomes[0]!.why).toBe(`matched nobody: "tanks"; the game picked #${us.jarl.id}`);
  });
  test("of units that follow the person now says that", () => { const { go, us } = stage("war", "taken"); expect(go("tanks")).toBe(`refused by #${us.tank.id}, #${us.tank2.id}: ${FOLLOWS}`); });
  test("that is no name stays one that matches nobody, for a general too", () => { for (const who of ["one model", "scouting"] as const) for (const w of ["gamma", "scoutb", "scout1", "my", "my gamma", "scouts of mine", "all my"]) expect([w, stage(who).go(w)]).toEqual([w, `nobody matches "${w}"`]); });
});
