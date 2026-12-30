import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { readLog } from "../src/record/log.ts";
import { called, keptBack, saidIn, tell } from "../src/record/story.ts";
import { Folder } from "../src/record/folder.ts";
import type { Side } from "../src/ui/sides.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sectorOf } from "../src/llm/places.ts";
import { Doc, El } from "./page.ts";
import { side as match } from "./sides.ts";

const OPUS = "claude-opus-5-6", HAIKU = "claude-haiku-5-5", MODELS = [OPUS, HAIKU], ROLES3 = ["economy", "scouting", "war"] as const;
let doc: Doc, kept: Map<string, string>, touch: boolean;
const g = globalThis as Record<string, unknown>, NAMES = ["document", "matchMedia", "localStorage", "getSelection", "ResizeObserver"], was = NAMES.map((k) => Object.getOwnPropertyDescriptor(g, k)), set = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
beforeEach(() => { doc = new Doc(); kept = new Map(); touch = false; set("document", doc); set("matchMedia", () => ({ matches: touch })); set("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }); set("getSelection", () => null); });
afterAll(() => NAMES.forEach((k, i) => (was[i] ? Object.defineProperty(g, k, was[i]!) : delete g[k])));
const llm = (more: Partial<Side> = {}): Side => ({ who: "llm", level: "normal", model: OPUS, effort: "low", style: "", gap: 5, ...more }), three = { economy: HAIKU, scouting: HAIKU, war: OPUS };

describe("the start screen of a side that models lead", () => {
  const form = async (s: Side, playable = true) => {
    const { modelsForm } = await import("../src/ui/sides.ts"), draw = () => { const rows: { label: string; value: string; options: [string, string][]; set: (v: string) => void }[] = [], kids = modelsForm(s, MODELS, (label, value, options, set) => { rows.push({ label, value, options, set }); return new El("label") as never; }, () => {}, playable) as unknown as El[]; return { rows, text: kids.map((k) => k.textContent).join("|") }; };
    return { s, draw, choose: (label: string, value: string) => { const r = draw().rows.find((v) => v.label.startsWith(label))!; expect(r.options.map(([v]) => v)).toContain(value); r.set(value); }, value: (label: string) => draw().rows.find((v) => v.label.startsWith(label))?.value };
  };
  test("is one model unless something else is chosen, and can have nobody on top as the last choice", async () => {
    const f = await form(llm()), { rows, text } = f.draw();
    expect(rows.map((r) => [r.label.split(":")[0], r.value])).toEqual([["Model", OPUS], ["Njord, quartermaster", ""], ["Bragi, scout master", ""], ["Tyr, marshal", ""], ["Reports to it", "5"]]);
    expect(rows[0]!.options.at(-1)).toEqual(["", "Nobody: three generals agree"]); expect(rows[1]!.options[0]).toEqual(["", "Nobody: it does it itself"]); expect(text).toContain("Its generals"); expect(text).toContain("How it should play");
  });
  test("with nobody on top each general has a model, and there is no pace to choose", async () => {
    const f = await form(llm({ under: { war: HAIKU } })); f.choose("Model", "");
    expect([f.value("Njord"), f.value("Bragi"), f.value("Tyr"), f.value("Reports to it")]).toEqual([OPUS, OPUS, HAIKU, undefined]); for (const r of f.draw().rows.slice(1)) expect(r.options.map(([v]) => v)).toEqual(MODELS);
    f.choose("Model", HAIKU); expect([f.value("Njord"), f.value("Tyr"), f.value("Reports to it"), f.draw().rows[1]!.options[0]![0]]).toEqual(["", HAIKU, "5", ""]);
  });
  test("whoever only looks at three generals gets back what was there before, also after the page was closed", async () => {
    const { generalsIn } = await import("../src/ui/sides.ts"), led = (s: Side) => generalsIn(s, MODELS).map((x) => `${x.role} ${x.model}`), all = (m: string) => ROLES3.map((r) => `${r} ${m}`);
    const f = await form(llm()); f.choose("Model", ""); expect(led(f.s)).toEqual(all(OPUS)); f.choose("Model", OPUS); expect([led(f.s), f.value("Reports to it")]).toEqual([[], "5"]);
    f.choose("Model", ""); const { mend } = await import("../src/ui/sides.ts"), again = await form(JSON.parse(JSON.stringify(f.s))); mend(again.s, MODELS); expect([again.s.model, led(again.s)]).toEqual(["", all(OPUS)]); again.choose("Model", HAIKU); expect([led(again.s), again.value("Reports to it")]).toEqual([[], "5"]);
    const own = await form(llm()); own.choose("Tyr", HAIKU); own.choose("Reports to it", "3"); own.choose("Model", ""); own.choose("Model", OPUS); expect([led(own.s), own.value("Reports to it")]).toEqual([["war claude-haiku-5-5"], "3"]);
  });
  test("a general that was chosen by hand among the three stays when there is a model on top again", async () => {
    const f = await form(llm()); f.choose("Model", ""); f.choose("Tyr", HAIKU); f.choose("Model", OPUS); expect([f.value("Njord"), f.value("Bragi"), f.value("Tyr"), f.value("Reports to it")]).toEqual(["", "", HAIKU, "10"]);
  });
  test("the pace goes back with the last general, unless it was changed by hand", async () => {
    const f = await form(llm({ gap: 3 })); f.choose("Tyr", HAIKU); f.choose("Njord", HAIKU); f.choose("Tyr", ""); expect(f.value("Reports to it")).toBe("10"); f.choose("Njord", ""); expect(f.value("Reports to it")).toBe("3");
    f.choose("Tyr", HAIKU); f.choose("Reports to it", "20"); f.choose("Tyr", ""); expect(f.value("Reports to it")).toBe("20");
    const gone = llm(); (await form(gone)).choose("Tyr", HAIKU); (await import("../src/ui/sides.ts")).mend(gone, [OPUS]); expect(gone.gap).toBe(5);
  });
  test("without a way to a model it has the choices of a model that plays alone", async () => {
    for (const s of [llm(), llm({ under: three }), llm({ model: "", under: three })]) { const { rows, text } = (await form(s, false)).draw(); expect(rows.map((r) => [r.label, r.value, r.options.length])).toEqual([["Model", OPUS, MODELS.length], ["Reports to it", "5", 5]]); expect(text).toContain("How it should play"); expect(text).not.toContain("generals"); }
  });
  test("the models of a side are told whether the clock stops while they think", async () => {
    const { setupOf } = await import("../src/ui/sides.ts"); for (const s of [llm(), llm({ under: three }), llm({ model: "", under: three })]) expect([true, false].map((wait) => setupOf(s, MODELS, wait).wait)).toEqual([true, false]);
  });
  test("a general makes the reports to the top one come every 10 seconds at most, until somebody changes it back", async () => {
    const f = await form(llm({ gap: 3 })); f.choose("Tyr", HAIKU); expect(f.value("Reports to it")).toBe("10"); f.choose("Reports to it", "5"); expect(f.value("Reports to it")).toBe("5"); f.choose("Tyr", ""); expect(f.value("Reports to it")).toBe("5");
    const slow = await form(llm({ gap: 20 })); slow.choose("Tyr", HAIKU); expect(slow.value("Reports to it")).toBe("20");
  });
  test("what was saved is read as it can be played now", async () => {
    const { generalsIn, mend } = await import("../src/ui/sides.ts"), read = (s: Partial<Side>) => { const v = llm(s); mend(v, MODELS); return [v.model, generalsIn(v, MODELS).map((x) => `${x.role} ${x.model}`)]; };
    expect(read({})).toEqual([OPUS, []]); expect(read({ generals: three })).toEqual([OPUS, []]); // of a person who played this side before
    expect(read({ under: three })).toEqual([OPUS, ["economy claude-haiku-5-5", "scouting claude-haiku-5-5", "war claude-opus-5-6"]]); expect(read({ model: "", under: three })[0]).toBe("");
    expect(read({ model: "claude-gone-1", under: three })).toEqual([OPUS, []]); expect(read({ model: "", under: { economy: HAIKU, war: HAIKU } })).toEqual([OPUS, []]); expect(read({ model: "", under: { ...three, war: "claude-gone-1" } })).toEqual([OPUS, []]);
    expect(read({ under: { war: "claude-gone-1", air: HAIKU, economy: HAIKU } as never })).toEqual([OPUS, ["economy claude-haiku-5-5"]]);
    expect(read({ model: "", top: "claude-gone-1", under: { war: HAIKU } })).toEqual([OPUS, []]);
  });
  test("as long as the server has not said which models there are, what was saved is left alone", async () => {
    const { mend } = await import("../src/ui/sides.ts"); for (const s of [llm({ model: "claude-gone-1", under: three }), llm({ model: "", under: three }), llm({ under: { war: "claude-gone-1" } })]) { const was = structuredClone(s); mend(s, []); expect(s).toEqual(was); }
  });
});

describe("the lower row of the start screen", () => {
  const read = (f: string) => Bun.file(new URL(`../${f}`, import.meta.url)).text();
  test("has the note about the models and the button that starts the match, and lies whole over what is behind it", async () => {
    const foot = /<div id="foot">([^]*?)<\/section>/.exec(await read("index.html"))?.[1] ?? ""; for (const id of ["llm-note", "start"]) expect(foot).toContain(`id="${id}"`);
    // the page has a padding below, so at bottom: 0 a strip under the row would show what lies there
    const rule = /\n\.high #foot \{([^}]*)\}/.exec(await read("src/ui/style.css"))![1]!; for (const part of ["position: sticky", "bottom: calc(-1 * var(--pad))", "margin-bottom: calc(-1 * var(--pad))", "padding-bottom: var(--pad)", "background: var(--ink)"]) expect(` ${rule}`).toContain(` ${part};`);
  });
  test("is set up from the page, which says there are models to choose only when the server has some", async () => {
    const main = await read("src/main.ts"); expect(main).toContain('\nkeepFoot($("menu"), $("foot"));\n'); expect(main).toMatch(/modelsForm\(s, llm\.models, pick, .*, !!llm\.provider\)\);/);
  });
  /** The page, 700 high with 1000 in it, and its row from 600 down. A field in it lies `top` below the edge of the window. */
  const page = async (high = 1000) => {
    const { keepFoot } = await import("../src/ui/foot.ts"), heard: Record<string, (e?: object) => void> = {}; let sized = () => {}; const seen: object[] = [];
    set("ResizeObserver", class { constructor(f: () => void) { sized = f; } observe(e: object) { seen.push(e); } });
    const part = new El("section"), menu = Object.assign(new El("main"), { clientHeight: 700, addEventListener: (kind: string, f: () => void) => { heard[kind] = f; } }), row = Object.assign(new El("div"), { getBoundingClientRect: () => ({ top: 600, bottom: 700 }) }); let all = high; Object.defineProperty(menu, "scrollHeight", { get: () => all });
    menu.append(part); keepFoot(menu as never, row as never); sized();
    const field = (top: number, inSide = true) => Object.assign(new El("textarea"), { getBoundingClientRect: () => ({ top: top - menu.scrollTop, bottom: top + 62 - menu.scrollTop }), matches: (what: string) => what === ".side *" && inSide }), focus = (top: number, inSide = true, e = field(top, inSide)) => { doc.on = e; heard.focusin?.(); return menu.scrollTop; };
    return { menu, part, seen, heard, field, focus, size: (to: number) => { all = to; sized(); } };
  };
  test("stays at the edge only while the rest is higher than the window", async () => {
    const p = await page(), stays = () => p.menu.className === "high"; expect(p.seen).toEqual([p.menu, p.part]); expect(stays()).toBe(true); p.size(700); expect(stays()).toBe(false); p.size(701); expect(stays()).toBe(true);
  });
  test("never lies over what has the focus, and nothing moves for what is in sight", async () => {
    const p = await page(); expect([p.focus(100), p.focus(538)]).toEqual([0, 0]); // the last one ends where the row begins
    expect(p.focus(560)).toBeGreaterThanOrEqual(22); p.menu.scrollTop = 0; expect(p.focus(800)).toBeGreaterThanOrEqual(262); p.menu.scrollTop = 0; expect(p.focus(640, false)).toBe(0); // in the row itself
    p.focus(560); p.menu.scrollTop = 0; p.heard.input?.(); expect(p.menu.scrollTop).toBeGreaterThanOrEqual(22); p.menu.scrollTop = 0; p.size(1000); expect(p.menu.scrollTop).toBeGreaterThanOrEqual(22); // it was moved away and one goes on writing, or the window got lower
    p.focus(560); p.menu.scrollTop = 580; p.heard.input?.(); expect(p.menu.scrollTop).toBeLessThanOrEqual(560); expect(p.menu.scrollTop).toBeGreaterThan(500); // or it is cut by the upper edge
  });
  test("moves nothing as long as a button of the mouse or a finger is down, and shows the field that was pressed when that is over", async () => {
    const p = await page(), at = () => p.menu.scrollTop, other = new El("select"), down = (target: object, pointerType = "mouse") => p.heard.pointerdown?.({ target, pointerType }), up = (pointerType = "mouse") => doc.fire("pointerup", { pointerType });
    const press = (kind: string) => { p.menu.scrollTop = 0; doc.on = null; const field = p.field(560); down(field, kind); return field; };
    let f = press("mouse"); expect(p.focus(560, true, f)).toBe(0); up(); expect(at()).toBeGreaterThanOrEqual(22);
    f = press("touch"); up("touch"); expect(p.focus(560, true, f)).toBe(0); doc.fire("click", {}); expect(at()).toBeGreaterThanOrEqual(22); // a tap gives the focus after the finger is up, and the letter it is on after that
    p.focus(560); p.menu.scrollTop = 0; down(doc.on!); expect(at()).toBe(0); up(); expect(at()).toBeGreaterThanOrEqual(22); // it had the focus before
    p.focus(560); p.menu.scrollTop = 0; down(other); up(); doc.fire("click", {}); expect(at()).toBe(0); // somebody who moved the page away and presses something else, such as the scroll bar
    press("touch"); doc.fire("pointercancel", {}); expect(p.focus(560)).toBeGreaterThanOrEqual(22); // the finger moved the page
    press("mouse"); doc.fire("keydown", {}); expect(p.focus(560)).toBeGreaterThanOrEqual(22); // the menu of the system can keep the release for itself
  });
});

describe("the name of a side", () => {
  const all: [Side, string, string][] = [[llm(), "Opus 5.6", "opus-5-6"], [llm({ under: { war: HAIKU } }), "Opus 5.6 with generals", "opus-5-6-with-generals"], [llm({ model: "", under: three }), "Three generals", "three-generals"], [llm({ who: "you", generals: three }), "You", "you-with-generals"], [llm({ who: "you" }), "You", "you"], [llm({ who: "script" }), "Script AI (normal)", "script-normal"]];
  test("is the same in the match, in its folder and on the page of recorded matches", async () => {
    const { folderOf, nameOf, playedBy } = await import("../src/ui/sides.ts"), under = mkdtempSync(join(tmpdir(), "idavoll-test-"));
    try { for (const [s, name, folder] of all) { expect(nameOf(s, MODELS)).toBe(name); expect(Folder.make(7, [folderOf(s, MODELS), "x"], under).path).toContain(`_${folder}_vs_x`); if (s.who === "llm") expect(called({ name: nameOf(s, MODELS), ...playedBy(s, MODELS) })).toBe(name); } } finally { rmSync(under, { recursive: true }); }
    expect(playedBy(all[2]![0], MODELS)).toEqual({ who: "model", style: "", generals: expect.any(Array) }); expect(playedBy(all[1]![0], MODELS)).toMatchObject({ who: "model", model: OPUS, gap: 5, generals: [{ role: "war", name: "Tyr", model: HAIKU }] }); expect(playedBy(all[0]![0], MODELS)).toEqual({ who: "model", model: OPUS, effort: "low", gap: 5, style: "" });
  });
  test("goes into a sentence", async () => {
    const { verb, whose } = await import("../src/ui/names.ts"); expect(["You", "Three generals", "Opus 5.6 with generals", "Opus 5.6"].map((n) => `${whose(n)} commander fell. ${n} ${verb(n, "wins", "win")}`)).toEqual(["Your commander fell. You win", "Three generals' commander fell. Three generals win", "Opus 5.6 with generals' commander fell. Opus 5.6 with generals wins", "Opus 5.6's commander fell. Opus 5.6 wins"]);
  });
});

describe("the card of a side with generals", () => {
  const open = async (o: Parameters<typeof match>[0] = {}, watch = false) => {
    const { Card } = await import("../src/ui/card.ts"), c = match(o), flown: number[][] = [], ctl = { side: watch ? -1 : 1, me: watch ? -1 : 1 }, card = new Card(c.sim, { cam: { flyTo: (...a: number[]) => void flown.push(a) } } as never, ctl, c.all, "Opus 5.6 with generals"), box = card.box as unknown as El;
    const draw = () => card.update(), said = () => { draw(); return box.querySelector(".talk")!.querySelectorAll("p").map((e) => e.textContent); }; doc.body.append(box); draw();
    return { ...c, card, box, ctl, flown, draw, said, show: () => { box.querySelector("label")!.querySelector("input")!.checked = true; draw(); }, rows: () => box.querySelectorAll(".gen").map((r) => r.children.map((e) => e.textContent.trim())), gens: () => box.querySelector(".gens")! };
  };
  const busy = async (c: Awaited<ReturnType<typeof open>>) => { c.models.top.next.push({ plan: "win early", say: "You are late, look at F7.", tell: [{ to: "Tyr", text: "hold F7" }] }); c.models.war.next.push({ plan: "tanks" }, { plan: "tanks", say: "On our way.", ask: { to: "Njord", text: "one engineer" } }); c.all.hear("hello"); await c.on(12); };
  test("against a person it shows only what is said between them, until its plans are asked for", async () => {
    const c = await open(); await busy(c);
    expect(c.said()).toEqual(["You: hello", "Opus 5.6 to you: You are late, look at F7."]); expect(c.gens().hidden).toBe(true); expect(c.box.querySelector("details")!.hidden).toBe(true); expect(c.box.textContent).not.toContain("hold F7"); expect(c.box.className.split(" ")).not.toContain("open"); // which gives it the room for its plans
    c.show(); expect(c.box.className.split(" ")).toContain("open"); expect(c.said()).toEqual(["You: hello", "Opus 5.6 to Tyr: hold F7", "Opus 5.6 to you: You are late, look at F7.", "Tyr: On our way.", "Tyr to Njord: one engineer"].map((l) => (l.startsWith("Tyr: ") ? `${l} No order given yet.` : l))); expect(c.gens().hidden).toBe(false);
    expect(c.box.querySelector(".ask")!.textContent).toBe("Tyr to Njord: one engineer");
  });
  test("against waves nobody plays the other side, so what it says is for whoever watches", async () => {
    const c = await open({}, true); c.staff.write("aloud", "", "Here they come."); expect(c.said()).toEqual(["Opus 5.6 to the opponent: Here they come."]);
    Object.assign(c.sim, { waves: {} }); c.staff.write("aloud", "", "Beaten."); expect(c.said().at(-1)).toBe("Opus 5.6 to whoever watches: Beaten.");
  });
  test("a place in what it says is found with your own eyes while its plans are hidden, and with its own when you watch", async () => {
    for (const watch of [false, true]) {
      const c = await open({}, watch), far = c.units[1]!.tank, near = c.mine.tank; expect([c.sim.detects(1, near), c.sim.detects(0, far)]).toEqual([false, false]); // the card is that of side 0, and you play side 1
      c.staff.write("aloud", "", `Your #${far.id} will not reach my #${near.id} at F7.`); c.draw(); const places = () => c.box.querySelectorAll(".place");
      expect(places().map((b) => b.textContent)).toEqual(watch ? [`#${near.id}`, "F7"] : [`#${far.id}`, "F7"]); places()[0]!.click(); const u = watch ? near : far; expect(c.flown[0]!.slice(0, 2)).toEqual([u.x, u.z]); places()[1]!.click(); expect(sectorOf(c.flown[1]![0]!, c.flown[1]![1]!, c.sim.map.size)).toBe("F7");
    }
  });
  test("has the top general and each general with state, plan and orders in force, and no way to call one off", async () => {
    const c = await open({}, true); await busy(c); c.draw();
    expect(c.rows()).toEqual([["Opus 5.6", "top general", "next report in 10 s", "win early"], ["Njord", "quartermaster", "", "Getting ready"], ["Bragi", "scout master", "", "Getting ready"], ["Tyr", "marshal", "", "tanks"]]);
    expect(c.box.querySelectorAll("li").map((l) => l.textContent)).toEqual(["hold F7"]); c.box.querySelector(".place")!.click(); expect(c.flown).toHaveLength(1); expect(c.said()).toContain("Opus 5.6 to the opponent: You are late, look at F7.");
  });
  test("adds up turns and price, with each model's own in the tooltip", async () => {
    const c = await open({}, true); await busy(c); c.draw(); const small = c.box.querySelector("small")!, n = c.all.models.reduce((s, m) => s + m.turns, 0);
    expect(small.textContent).toBe(`${n} turns, 1.0 s each, about $${(n / 100).toFixed(2)} at API prices`); expect(small.title.split("\n").map((l) => l.split(":")[0])).toEqual(["Opus 5.6", "Njord", "Bragi", "Tyr"]); expect(small.title).toContain("Opus 5.6: 1 turns, 1.0 s each, about $0.01");
  });
  test("folds, and stays so in the next match. With a finger it begins folded", async () => {
    const c = await open(), folded = (b: El) => b.className.split(" ").includes("folded"); expect(folded(c.box)).toBe(false); c.box.querySelector(".fold")!.click(); expect(folded(c.box)).toBe(true); expect(folded((await open()).box)).toBe(true); kept.clear(); touch = true; expect(folded((await open()).box)).toBe(true);
  });
  test("a card that was folded is folded again next time, for each side on its own", async () => {
    const { Card } = await import("../src/ui/card.ts"), folded = (n: number) => { const c = match(); return (new Card(c.sim, { cam: {} } as never, { side: -1, me: -1 }, Object.assign(Object.create(c.all), { side: n }), "x").box as unknown as El); }, is = () => [0, 1].map((n) => folded(n).className.split(" ").includes("folded")), press = (n: number) => folded(n).querySelector(".fold")!.click();
    expect(is()).toEqual([false, false]); press(1); expect(is()).toEqual([false, true]); press(0); expect(is()).toEqual([true, true]); press(1); expect(is()).toEqual([true, false]);
  });
  test("of three with nobody on top has no row for one, and Tyr speaks to the opponent", async () => {
    const c = await open({ top: false }); c.all.hear("hello"); c.models.war.next.push({ say: "Go home." }, { say: "Go home." }); await c.on(130); expect(c.said()).toEqual(["You: hello", "Tyr to you: Go home."]); c.show(); expect(c.rows().map((r) => r[0])).toEqual(["Njord", "Bragi", "Tyr"]); expect(c.box.textContent).not.toContain("top general");
  });
  test("why a side cannot be reached is said with its plans hidden, by the name that the card has, and no more than that", async () => {
    const down = () => Object.assign(new Error("Overloaded"), { unasked: true });
    for (const top of [true, false]) {
      const c = await open({ top }), { models } = c; models.economy.next.push({ plan: "secret metal" }); if (top) models.top.next.push({ tell: Array.from({ length: 9 }, (_, i) => ({ to: "Tyr", text: `secret ${i}` })) }, down(), down()); models.war.next.push({ plan: "secret tanks", ask: { to: "Njord", text: "secret engineers" } }, down(), down());
      await c.on(260); expect(c.talk("note").join()).toContain(top ? "secret 0" : "Overloaded"); // an order that was pushed out is a note too
      expect(c.said()).toEqual(top ? ["Tyr does not answer: Overloaded", "Opus 5.6 does not answer: Overloaded"] : ["Tyr does not answer: Overloaded"]); expect(c.gens().hidden).toBe(true); expect(c.box.querySelector(".talk")!.textContent).not.toContain("secret");
    }
  });
  test("asks for the plans of one or of several", async () => {
    for (const [top, watch, text] of [[true, false, "Show its plans (spoils the surprise)"], [false, false, "Show their plans (spoils the surprise)"], [true, true, "Show its plans"], [false, true, "Show their plans"]] as const) expect((await open({ top }, watch)).box.querySelector("label")!.textContent).toBe(text);
  });
  test("a place that a finger is on stays until it has been lifted", async () => {
    const c = await open({}, true); await busy(c); c.draw(); const place = c.box.querySelector(".place")!; c.box.onpointerdown!({}); c.staff.write("note", "Tyr", "x"); c.draw(); expect(c.box.contains(place)).toBe(true); c.box.onclick!({}); c.draw(); expect(c.box.contains(place)).toBe(false);
  });
});

describe("the recording", () => {
  test("of a top general with three generals tells who gave each order, and what was said", async () => {
    const c = match(); c.models.top.next.push({ tell: [{ to: "Tyr", text: "hold F7" }], say: "Hi." }, { callOff: [{ to: "Tyr", n: 1 }], tell: { to: "all", text: "come home" } }); c.models.war.next.push({}, { say: "Holding.", orders: [{ do: "stop", who: `#${c.mine.tank.id}` }] }, {}, { say: "Holding." }); c.all.hear("give up"); await c.on(260); c.rec.close();
    const s = tell(readLog(c.log())), of = (role?: string) => s.models.find((m) => m.side === 0 && m.role === role)!; expect(s.how).toBe("left");
    expect(of("war").said.map((v) => [v.by, v.n, v.text, v.over?.how])).toEqual([["lead", 1, "hold F7", "calledOff"], ["lead", 2, "come home", undefined]]); expect(of().said.map((v) => [v.by, v.text])).toEqual([[undefined, "give up"], ["war", "Holding."]]);
    expect(s.orders.find((o) => o.cmd?.c === "stop")).toMatchObject({ side: 0, role: "war" });
    const back = s.turns.filter((t) => t.role === "war" && t.side === 0 && saidIn(t.text).say).map((t) => keptBack(s, t, "Holding.")); expect(back).toEqual([false, true]);
  });
  test("of an answer says what a top general tells and calls off, in every form it is read in", () => {
    expect(saidIn('{"tell":[{"to":"Tyr","text":"hold F7"}],"callOff":[{"to":"all","n":2}]}')).toMatchObject({ tell: [{ to: "Tyr", text: "hold F7" }], callOff: [{ to: "all", n: 2 }] });
    expect(saidIn('{"tell":"Tyr: hold F7","callOff":"Tyr: 2"}')).toMatchObject({ tell: [{ to: "Tyr", text: "hold F7" }], callOff: [{ to: "Tyr", n: 2 }] }); expect(saidIn('{"callOff":[{"to":"Tyr"}]}').callOff).toEqual(['{"to":"Tyr"}']);
  });
  test("of three with nobody on top has the requests and the opponent's words to Tyr", async () => {
    const c = match({ top: false }); c.models.economy.next.push({ ask: { to: "Tyr", text: "one engineer" } }); c.all.hear("give up"); await c.on(20); c.rec.close(); const s = tell(readLog(c.log()));
    expect(s.models.filter((m) => m.side === 0).map((m) => m.role)).toEqual([...ROLES3]); expect(s.models.find((m) => m.side === 0 && m.role === "war")!.said.map((v) => [v.by, v.text])).toEqual([[undefined, "give up"], ["economy", "one engineer"]]);
  });
});
