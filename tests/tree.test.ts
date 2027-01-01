import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { BIG_WORKS, DEFS, DEF_IDS as ALL, type DefId } from "../src/sim/defs.ts";
import { Sim } from "../src/sim/sim.ts";
import type { Side, Tree } from "../src/ui/tree.ts";
import { Doc, El } from "./page.ts";

const doc = new Doc();
let tree: typeof import("../src/ui/tree.ts");
beforeAll(async () => { Object.assign(globalThis, { document: doc }); tree = await import("../src/ui/tree.ts"); });
afterAll(() => { delete (globalThis as { document?: unknown }).document; }); // other test files share this process

/** All that somebody can make, and the commander. */
const DEF_IDS = ALL.filter((id) => !DEFS[id].horde);

describe("the way to each thing", () => {
  test("everything in the table can be got to, one step after the other, each made by the one before it", () => {
    for (const id of DEF_IDS) {
      const way = tree.wayTo(id);
      expect([id, way[0], way.at(-1)]).toEqual([id, "commander", id]);
      way.slice(1).forEach((to, i) => { expect([to, tree.makersOf(to).includes(way[i]!)]).toEqual([to, true]); expect(DEFS[to].level).toBeGreaterThanOrEqual(DEFS[way[i]!].level); });
    }
    expect(tree.wayTo("jotun")).toEqual(["commander", "land_factory", "land_factory_2", "engineer_2", "forge", "jotun"]);
    for (const id of BIG_WORKS) expect(tree.wayTo(id)).toEqual(["commander", "land_factory", "land_factory_2", "engineer_2", ...(id === "muspel" ? ["forge", "eir"] as const : []), id]);
  });

  test("who can make it: for a building of level 1 every builder, for a bastion a Sindre or a High Jarl", () => {
    expect([tree.makersOf("solar"), tree.makersOf("bastion"), tree.makersOf("tank"), tree.makersOf("mex_2"), tree.makersOf("commander")]).toEqual([["commander", "commander_2", "engineer", "engineer_2", "armed_engineer", "eir"], ["commander_2", "engineer_2", "eir"], ["land_factory", "land_factory_2"], ["mex"], []]);
    expect([tree.makersOf("forge"), tree.makersOf("commander_2")]).toEqual([["engineer_2", "eir"], ["commander"]]);
  });

  test("what is left of it goes by what a side has, and nothing is asked for that it can do without", () => {
    const left = (id: DefId, ...ids: DefId[]) => tree.ahead(id, new Map(ids.map((k) => [k, 1])));
    expect(tree.ahead("forge", null)).toEqual(["land_factory", "land_factory_2", "engineer_2", "forge"]);
    expect(left("forge", "commander")).toEqual(["land_factory", "land_factory_2", "engineer_2", "forge"]);
    expect(left("forge", "commander", "land_factory")).toEqual(["land_factory_2", "engineer_2", "forge"]);
    // the factory of level 1 is gone when it has become one of level 2
    expect(left("forge", "commander", "land_factory_2")).toEqual(["engineer_2", "forge"]);
    expect(left("tank", "commander", "land_factory_2")).toEqual(["tank"]);
    expect(left("forge", "commander", "engineer_2")).toEqual(["forge"]);
    // a High Jarl is another way to what is of level 2, but only when there is one, and never to a Forge
    expect([left("bastion", "commander_2"), left("fusion", "commander_2", "land_factory"), left("bastion", "commander"), left("forge", "commander_2")]).toEqual([["bastion"], ["fusion"], ["land_factory", "land_factory_2", "engineer_2", "bastion"], ["land_factory", "land_factory_2", "engineer_2", "forge"]]);
    // the Sindre that began the Forge is dead: a Jotun takes none, another Forge does
    expect([left("jotun", "commander", "forge"), left("forge", "commander", "land_factory", "forge")]).toEqual([["jotun"], ["land_factory_2", "engineer_2", "forge"]]);
    expect(left("land_factory", "commander", "engineer")).toEqual(["land_factory"]);
    // after a lost match there is no Jarl: it goes by who is left, and from the start when nobody is
    expect([left("solar", "land_factory"), left("bastion", "land_factory_2", "tank"), left("tank", "solar"), left("solar")]).toEqual([["engineer", "solar"], ["engineer_2", "bastion"], ["land_factory", "tank"], ["solar"]]);
  });

  test("a side has what is its own, finished and alive", () => {
    const s = new Sim(7, [{ name: "A" }, { name: "B" }]), put = (id: DefId, side: number, progress = 1) => s.spawn(id, side, 1024, 1024, progress);
    put("tank", 0); put("tank", 0); put("tank", 0, 0.9); put("tank", 0).dead = true; put("forge", 1); put("land_factory", 0, 0.5);
    expect([...tree.owned(s, 0)]).toEqual([["commander", 1], ["tank", 2]]);
    expect([...tree.owned(s, 1)]).toEqual([["commander", 1], ["forge", 1]]);
  });
});

describe("the dialog", () => {
  /** As it is after it was opened. */
  const open = (side: Side | null = null, at?: DefId) => {
    const box = new El("dialog"); doc.body.replaceChildren(box);
    const t: Tree = new tree.Tree(box as unknown as HTMLDialogElement); t.toggle("#3fa9dc", side, at);
    const tiles = () => box.querySelector(".chart")!.children.filter((e) => e.tag === "button"), tile = (id: DefId) => tiles().find((b) => b.kids[1] === DEFS[id].name)!, about = () => box.querySelector(".about")!.textContent, lit = () => tiles().filter((b) => b.className.split(" ").includes("way")).map((b) => b.kids[1]);
    const point = (id: DefId, by = 1, across = 0) => tile(id).onpointermove!({ movementX: across, movementY: by }), button = () => box.querySelector(".go")!;
    return { box, t, tiles, tile, point, about, lit, button, svg: () => box.querySelector(".lines")!.innerHTML };
  };
  /** Left, top, right and bottom of what has a place of its own. */
  const edges = (e: El, w = tree.W, h = tree.H) => { const n = (k: string) => Number(new RegExp(`${k}:([\\d.]+)px`).exec(e.style as unknown as string)?.[1]), x = n("left"), y = n("top"); return [x, y, x + (n("width") || w), y + (n("height") || h)] as const; };

  test("each thing has a tile in the column of its level, and none lies on another", () => {
    const { box, tiles, tile } = open(), all = tiles().map((b) => [b.kids[1] as string, edges(b)] as const);
    expect(all.length).toBe(DEF_IDS.length);
    for (const [a, p] of all) for (const [b, q] of all) if (a !== b) expect([a, b, p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1]]).toEqual([a, b, true]);
    const columns = box.querySelectorAll(".level").map((e) => [e.textContent, edges(e)] as const);
    expect(columns.map(([name]) => name)).toEqual(["Level 1", "Level 2", "Level 3"]);
    for (const id of DEF_IDS) if (id !== "commander") { const [x, , r] = edges(tile(id)); expect([id, columns.filter(([, c]) => x >= c[0] && r <= c[2]).map(([name]) => name)]).toEqual([id, [`Level ${DEFS[id].level}`]]); }
  });

  test("the chart fits on an iPad held sideways, 1180 pixels wide, without scrolling", () => {
    const { box } = open(), css = readFileSync(new URL("../src/ui/style.css", import.meta.url), "utf8"), [wide, share, pad] = /#tree \{ width: (\d+)px; max-width: (\d+)vw;.*?padding: \d+px (\d+)px/.exec(css)!.slice(1).map(Number) as [number, number, number];
    const room = Math.min(wide, (1180 * share) / 100) - 2 * pad - 2; expect(Number(/width:(\d+)px/.exec(box.querySelector(".chart")!.style as unknown as string)![1])).toBeLessThanOrEqual(room);
    expect(Number(/\.chart button \{ width: (\d+)px/.exec(css)![1])).toBe(tree.W); // the lines are drawn for tiles of this width
  });

  test("the word on a line touches neither the edge of a group nor a tile", () => {
    const { box, tiles, svg } = open(), HALF = 18.5, HIGH = 10, words = [...svg().matchAll(/<text x="([\d.]+)" y="([\d.]+)">upgrade</g)].map(([, x, y]) => [Number(x), Number(y)] as const); expect(words.length).toBe(6); // about 37 wide, in letters of 13 pixels
    for (const [x, y] of words) for (const e of [...box.querySelectorAll(".group"), ...tiles()]) { const [l, t, r, b] = edges(e); expect([x, y, e.textContent, x - HALF < r + 2 && x + HALF > l - 2 && y - HIGH < b && y > t]).toEqual([x, y, e.textContent, false]); }
  });

  test("what nobody can make has no tile, and with one of those selected the dialog shows what was looked at last", () => {
    expect([ALL.filter((id) => DEFS[id].horde), tree.makersOf("draugr")]).toEqual([["draugr"], []]);
    const { box, t, about } = open(null, "tank"); box.close(); t.toggle("#3fa9dc", null, "draugr"); expect([box.open, about().startsWith(DEFS.tank.name)]).toEqual([true, true]);
  });

  test("a line leads into each thing from who makes it, and goes through no other tile", () => {
    const { box, tiles, tile, svg } = open(), group = (id: DefId) => box.querySelectorAll(".group").find((g) => { const [x, y, r, b] = edges(g), t = edges(tile(id)); return t[0] >= x && t[1] >= y && t[2] <= r && t[3] <= b; });
    const got = [...svg().matchAll(/<path d="M([\d.]+) ([\d.]+)([^"]*)"/g)].map(([, x, y, rest]) => { let [px, py] = [Number(x), Number(y)]; const turns = [[px, py]]; for (const [, k, v] of rest!.matchAll(/([HV])([\d.]+)/g)) { if (k === "H") px = Number(v); else py = Number(v); turns.push([px, py]); } return turns as [number, number][]; });
    const touches = (t: readonly number[], [x, y]: [number, number], by = 0.5) => x >= t[0]! - by && x <= t[2]! + by && y >= t[1]! - by && y <= t[3]! + by;
    expect([got.length, svg().match(/class="up /g)!.length, svg().match(/>upgrade</g)!.length]).toEqual([DEF_IDS.length - 1, ...Array(2).fill(DEF_IDS.filter((id) => DEFS[id].from).length)]);
    // the word stands just over the line into each upgrade, beside it, or beside a line down to what is under what it was
    const words = [...svg().matchAll(/<text x="[\d.]+" y="([\d.]+)">upgrade</g)].map((t) => Number(t[1])).sort(), upgrades = DEF_IDS.filter((id) => DEFS[id].from).map((id) => { const [x, y, , d] = edges(tile(id)); return edges(tile(DEFS[id].from!))[0] === x ? y - 5 : (y + d) / 2 - 6; });
    expect(words).toEqual(upgrades.sort());
    const want = DEF_IDS.filter((id) => id !== "commander").map((id) => [tree.wayTo(id).at(-2)!, id] as const);
    for (const [from, to] of want) {
      const end = group(to) ?? tile(to);
      expect([from, to, got.some((l) => touches(edges(tile(from)), l[0]!) && touches(edges(end), l.at(-1)!))]).toEqual([from, to, true]);
    }
    for (const l of got) for (const b of tiles()) {
      const [x, y, r, d] = edges(b), inside = l.slice(1).some((p, i) => { const q = l[i]!; return Math.max(p[0], q[0]) > x + 1 && Math.min(p[0], q[0]) < r - 1 && Math.max(p[1], q[1]) > y + 1 && Math.min(p[1], q[1]) < d - 1; });
      expect([b.kids[1], l, inside]).toEqual([b.kids[1], l, false]);
    }
  });

  test("before a match it lights up the whole way to what one points at, and says what that costs", () => {
    const { tile, point, about, lit, svg, tiles } = open(), names = (id: DefId) => tree.wayTo(id).map((k) => DEFS[k].name).sort();
    expect([lit().sort(), svg().match(/class="[^"]*lit"/g)!.length]).toEqual([names("jotun"), 5]); // it begins with the end of the longest way
    const sum = (k: "metal" | "energy", ...ids: DefId[]) => ids.reduce((n, id) => n + DEFS[id][k], 0).toLocaleString("en"), way: DefId[] = ["land_factory", "land_factory_2", "engineer_2", "bastion"];
    point("bastion");
    expect([lit().sort(), doc.activeElement === tile("bastion"), tiles().filter((b) => b.className.includes("on")).map((b) => b.kids[1])]).toEqual([names("bastion"), true, [DEFS.bastion.name]]);
    expect(about()).toContain(`With all that comes before it, it costs ${sum("metal", ...way)} metal and ${sum("energy", ...way)} energy.`);
    for (const text of [DEFS.bastion.role, `${DEFS.bastion.metal} metal, 4,500 energy`, `Hit points${DEFS.bastion.hp.toLocaleString("en")}`, `${Math.round(DEFS.bastion.work / DEFS.engineer_2.build!.power)} s with one ${DEFS.engineer_2.name}`, "Made byHigh Jarl, Sindre", "range 280", "hits only the ground"]) expect(about()).toContain(text);
    tile("solar").focus(); expect([lit().sort(), about().includes("comes before it"), about().includes("Made byJarl, High Jarl, Brokk, Sindre")]).toEqual([names("solar"), false, true]); // with the keys too
    tile("mex_2").onclick!({}); expect(about()).toContain(`${Math.round(DEFS.mex_2.work / DEFS.mex.grows!.power)} s by itself`);
    point("commander_2"); expect(about()).toContain("125 s by itself"); expect(about()).toContain("an upgrade of the Jarl"); expect(lit().sort()).toEqual(names("commander_2"));
    expect(tiles().some((b) => b.className.includes("far") || b.kids[2] instanceof El && b.kids[2].textContent)).toBe(false); // nobody has anything yet
  });

  test("in a match it says how many one has, what one cannot make yet, and what has to come first", () => {
    const have = new Map<DefId, number>([["commander", 1], ["land_factory", 1], ["engineer", 4]]), { box, point, about, tiles } = open({ name: "You", have }, "engineer"), says = (id: DefId) => { point(id); return about(); };
    expect([about().includes("You have 4."), box.textContent.includes("how many you have. What is pale takes something you do not have yet.")]).toEqual([true, true]);
    expect(tiles().map((b) => [b.kids[1], (b.kids[2] as El).textContent]).filter(([, n]) => n)).toEqual([[DEFS.commander.name, "1"], [DEFS.land_factory.name, "1"], [DEFS.engineer.name, "4"]]);
    const far = tiles().filter((b) => b.className.includes("far")).map((b) => b.kids[1]);
    expect(far.sort()).toEqual((["bomber", "fighter", "air_factory_2", "heavy_bomber", "heavy_fighter", "heavy_tank", "sniper", "engineer_2", "armed_engineer", "heavy_flak", "mex_2", "radar_2", "bastion", "gungnir", "fusion", "forge", "jotun", "fenrir", "eir", "muspel"] as const).map((id) => DEFS[id].name).sort());
    expect(says("bastion")).toContain(`First: ${DEFS.land_factory_2.name}, then ${DEFS.engineer_2.name}. With those it costs`);
    expect(says("fighter")).toContain(`First: ${DEFS.air_factory.name}. With that it costs`);
    for (const id of ["land_factory_2", "air_factory", "tank"] as const) expect([id, says(id).includes("Nothing has to come first.")]).toEqual([id, true]);
    expect(says("engineer")).not.toContain("come first"); // there are four
    expect(says("commander")).toContain("You have 1."); expect(says("commander")).not.toContain("costs");
    // a Jarl that fell is not made again, and without a builder nothing can be started
    const lost = open({ name: "You", have: new Map([["land_factory", 1]]) }, "commander"); expect(lost.about()).not.toContain("Nothing has to come first.");
    expect(["commander", "solar", "tank"].map((id) => lost.tile(id as DefId).className.includes("far"))).toEqual([true, true, false]);
    const high = open({ name: "You", have: new Map([["commander_2", 1]]) }, "commander"), pale = (o: ReturnType<typeof open>, id: DefId) => o.tile(id).className.includes("far"); // but one who has become a High Jarl is still there
    expect([pale(high, "commander"), pale(high, "commander_2"), pale(high, "bastion"), pale(high, "forge")]).toEqual([false, false, false, true]);
    expect(high.about()).toContain("It has been upgraded."); expect(high.about()).not.toContain("costs"); expect([lost.about(), says("commander")].some((t) => t.includes("It has been upgraded."))).toBe(false);
    const alone = open({ name: "You", have: new Map([["land_factory_2", 1]]) }, "tank"); expect(pale(alone, "land_factory")).toBe(true); // nobody is left to build another
    lost.point("solar"); expect(lost.about()).toContain(`First: ${DEFS.engineer.name}. With that it costs`);
    const none = open({ name: "You", have: new Map() }, "solar"); expect([none.about().includes("Nothing has to come first."), none.tiles().every((b) => b.className.includes("far"))]).toEqual([false, true]);
    // through the eyes of somebody else
    const other = open({ name: "Opus 5.6", have }, "engineer"); expect([other.about().includes("Opus 5.6 has 4."), other.box.textContent.includes("how many Opus 5.6 has. What is pale takes something it does not have yet."), other.box.textContent.includes("you")]).toEqual([true, true, false]);
  });

  test("the damage is what a match gives: per second, or for an aircraft what one bomb or missile does", () => {
    const { point, about } = open(), says = (id: DefId) => { point(id); return about(); };
    for (const id of DEF_IDS.filter((k) => DEFS[k].weapon)) {
      const w = DEFS[id].weapon!, up = w.hits === "air", s = new Sim(7, [{ name: "A" }, { name: "B" }]), b = s.commander(0)!, at = s.findPlacement("silo", b.x + 200, b.z + 200)!;
      const foe = s.spawn(up ? "bomber" : "silo", 1, at.x, at.z, 1), u = s.spawn(id, 0, at.x - w.range * 0.6, at.z, 1); s.spawn("radar", 0, b.x, b.z, 1); // artillery sees less far than it shoots
      foe.hp = 1e9; s.issue(0, { c: "order", units: [u.id], order: { t: "attack", target: foe.id } });
      let hp = foe.hp, from = 0, to = 0, one = 0, dealt = 0;
      for (let i = 0; i < 900; i++) { if (up) { foe.x = at.x; foe.z = at.z; } s.step(); if (foe.hp < hp) { if (from) dealt += hp - foe.hp; else { from = s.time; one = hp - foe.hp; } to = s.time; hp = foe.hp; } } // the first hit starts the clock
      const [, n, per] = /([\d,]+) damage(\/s| a bomb| a missile)/.exec(says(id))!, real = per === "/s" ? dealt / (to - from) : one, said = Number(n!.replace(",", ""));
      expect([id, real > 5, Math.abs(said - real) < Math.max(1, real * 0.03) || `says ${said}${per}, is ${real.toFixed(1)}`]).toEqual([id, true, true]);
    }
    const w = DEFS.heavy_bomber.weapon!;
    expect(says("heavy_bomber")).toContain(`Weapon${w.damage.toLocaleString("en")} damage a bomb (${w.toUnits} to units), hits only the ground`);
    expect(says("bomber")).toContain(`Weapon${DEFS.bomber.weapon!.damage} damage a bomb, hits only the ground`);
    expect(says("fighter")).toContain(`Weaponrange ${DEFS.fighter.weapon!.range}, ${DEFS.fighter.weapon!.damage} damage a missile, hits only aircraft`);
    expect(says("flak")).toContain(`Weaponrange ${DEFS.flak.weapon!.range}, `); expect(says("flak")).toContain("damage/s, hits only aircraft");
  });

  test("a tile that comes up under a pointer at rest is not chosen by it: the pointer has to move first", () => {
    const { tile, point, about } = open(null, "tank"), { jumps } = doc; point("radar", 0);
    expect([about().startsWith(DEFS.tank.name), doc.activeElement === tile("tank")]).toEqual([true, true]);
    point("radar"); expect([about().startsWith(DEFS.radar.name), doc.activeElement === tile("radar")]).toEqual([true, true]);
    point("silo", 0, -1); expect([about().startsWith(DEFS.silo.name), doc.activeElement === tile("silo"), doc.jumps]).toEqual([true, true, jumps]); // straight to the side too, and nothing scrolls under the pointer
  });

  test("the pictures have the colour of the side, and the button says where it leads", () => {
    const alone = open(), match = open({ name: "You", have: new Map() }), red = new El("dialog"); doc.body.replaceChildren(red); new tree.Tree(red as unknown as HTMLDialogElement).toggle("#e0533a", null);
    for (const [box, color] of [[match.box, "#3fa9dc"], [red, "#e0533a"]] as const) { const pictures = box.querySelectorAll("img"); expect([pictures.length, pictures.filter((p) => p.src.includes(color)).length]).toEqual([DEF_IDS.length + 1, DEF_IDS.length + 1]); }
    for (const [{ box, button }, says] of [[alone, "Close"], [match, "Back to the match"]] as const) { expect([box.open, button().textContent]).toEqual([true, says]); button().click(); expect(box.open).toBe(false); }
  });

  test("U opens and closes it, and it begins with what was looked at last, or with what is selected", () => {
    const { box, t, tile, point, about } = open(); point("radar");
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) { box.press("u", more); expect(box.open).toBe(true); }
    box.press("a"); expect(box.open).toBe(true);
    box.press("U"); expect(box.open).toBe(false);
    t.toggle("#3fa9dc", null); expect([box.open, about().startsWith(DEFS.radar.name)]).toEqual([true, true]);
    t.toggle("#3fa9dc", null); expect(box.open).toBe(false);
    t.toggle("#3fa9dc", null, "flak"); expect([about().startsWith(DEFS.flak.name), doc.activeElement === tile("flak")]).toEqual([true, true]);
  });
});
