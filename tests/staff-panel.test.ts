import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { RoleId } from "../src/llm/role.ts";
import { sectorOf } from "../src/llm/places.ts";
import type { Unit } from "../src/sim/sim.ts";
import { Doc, El } from "./page.ts";
import { camp } from "./staff.ts";

let doc: Doc, win: Doc, kept: Map<string, string>, touch: boolean;
const g = globalThis as Record<string, unknown>, NAMES = ["document", "window", "matchMedia", "localStorage"], was = NAMES.map((k) => Object.getOwnPropertyDescriptor(g, k)), set = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, value });
beforeEach(() => {
  doc = new Doc(); win = new Doc(); kept = new Map(); touch = false;
  const ids = new Map<string, El>(); for (const id of ["staff", "enter", "enter-does"]) { const e = new El("section"); e.hidden = true; ids.set(id, e); doc.body.append(e); }
  set("document", Object.assign(doc, { getElementById: (id: string) => ids.get(id) })); set("window", win); set("matchMedia", () => ({ matches: touch })); set("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterAll(() => NAMES.forEach((k, i) => (was[i] ? Object.defineProperty(g, k, was[i]!) : delete g[k])));

/** The panel over a real match. */
async function open(roles?: RoleId[]) {
  const { StaffPanel } = await import("../src/ui/staff.ts"), c = camp(roles), flown: number[][] = [], ctl = { selection: [] as Unit[], side: 0, pointed: null as { x: number; z: number } | null }, cam = { x: c.sim.map.starts[1]!.x, z: c.sim.map.starts[1]!.z, flyTo: (...a: number[]) => void flown.push(a) };
  const panel = new StaffPanel(c.sim, { cam } as never, ctl, c.staff), box = (document as unknown as { getElementById(id: string): El }).getElementById("staff"), field = box.querySelector("form input")!, form = box.querySelector("form")! as El & { onsubmit(e: object): void };
  const draw = () => panel.update(), rows = () => box.querySelectorAll(".gen"), text = (path: string) => path.split(" ").reduce((all, what) => all.flatMap((e) => e.querySelectorAll(what)), [box]).map((e) => e.textContent), stop = { stopPropagation() {}, preventDefault() {} };
  draw();
  return { ...c, panel, box, field, draw, rows, text, flown, ctl, cam, choose: (n: number) => { rows()[n]!.mouse(); draw(); }, send: () => { form.onsubmit(stop); draw(); }, write: (t: string) => { field.focus(); field.value = t; form.onsubmit(stop); draw(); }, enter: (e: object = {}) => { let used = false; doc.fire("keydown", { key: "Enter", target: doc.body, preventDefault: () => { used = true; }, ...e }); return used; } };
}

describe("the start screen", () => {
  const MODELS = ["claude-opus-5-6", "claude-haiku-5-5"];
  const form = async (chosen: object | undefined, models: string[]) => { const { generalsForm } = await import("../src/ui/staff.ts"), rows: { label: string; value: string; options: [string, string][]; set: (v: string) => void }[] = [], got: string[] = [], kids = generalsForm(chosen, models, (label, value, options, set) => { rows.push({ label, value, options, set }); return new El("label") as never; }, (role, m) => void got.push(`${role} ${m}`)); return { rows, got, kids }; };
  test("offers a model for each general, and nobody first", async () => {
    const { rows, got, kids } = await form(undefined, MODELS);
    expect((kids[0] as unknown as El).textContent).toBe("Your generals");
    expect(rows.map((r) => [r.label.split(":")[0], r.value, r.options])).toEqual(["Njord, quartermaster", "Bragi, scout master", "Tyr, marshal"].map((l) => [l, "", [["", "Nobody: you do it"], ["claude-opus-5-6", "Opus 5.6"], ["claude-haiku-5-5", "Haiku 5.5"]]]));
    rows[2]!.set("claude-haiku-5-5"); expect(got).toEqual(["war claude-haiku-5-5"]);
  });
  test("has no generals when the server runs no model", async () => { expect((await form({ war: MODELS[0] }, [])).kids).toEqual([]); });
  test("reads an old setup, and a model that is gone, as nobody", async () => {
    const { generalsOf } = await import("../src/ui/staff.ts"), saved = { economy: "claude-gone-1", scouting: "", war: MODELS[1]! };
    expect(generalsOf(undefined, MODELS)).toEqual([]); expect(generalsOf(saved, [])).toEqual([]);
    expect(generalsOf(saved, MODELS)).toEqual([{ role: "war", name: "Tyr", model: MODELS[1]!, effort: "low" }]);
    expect((await form(saved, MODELS)).rows.map((r) => r.value)).toEqual(["", "", MODELS[1]!]); expect(saved.economy).toBe("claude-gone-1");
  });
});

describe("the panel", () => {
  test("has a row for each general with its state and plan, and one for all when there are several", async () => {
    const p = await open(["economy", "war"]); p.models.economy.next.push({ plan: "metal first" }); p.models.war.hold = true; await p.on(2); p.draw();
    expect(p.rows().map((r) => [r.querySelector("b")!.textContent, r.querySelector(".st")?.textContent, r.querySelector(".plan")?.textContent])).toEqual([["Njord", "", "metal first"], ["Tyr", "thinking", "Getting ready"], ["All", undefined, undefined]]);
    expect(p.rows()[2]!.hidden).toBe(false); expect(p.box.hidden).toBe(false);
    p.panel.close(); expect(p.box.hidden).toBe(true); expect((await open(["war"])).rows()[1]!.hidden).toBe(true);
  });
  test("writes to the one that was clicked, or to all, and says whom", async () => {
    const p = await open(["economy", "war"]); expect(p.field.placeholder).toBe("To Njord: press Enter");
    p.choose(1); expect([p.field.placeholder, doc.activeElement === p.field]).toEqual(["To Tyr: press Enter", true]); p.write("hold");
    p.choose(2); expect(p.field.placeholder).toBe("To all: press Enter"); p.write("come home"); p.write("Njord, more power");
    expect(p.staff.generals.map((v) => v.orders.map((o) => o.words))).toEqual([["come home", "more power"], ["hold", "come home"]]);
    expect(p.text("li span")).toEqual(["come home", "more power", "hold", "come home"]); expect(p.text(".me")).toEqual(["You to Tyr: hold", "You to all: come home", "You to Njord: more power"]);
  });
  test("calls an order off with its ×", async () => {
    const p = await open(["war"]); p.write("one"); p.write("two"); p.box.querySelector("li button")!.click(); p.draw(); expect(p.text("li span")).toEqual(["two"]); expect(p.g("war").orders.map((o) => o.n)).toEqual([2]);
  });
  test("keeps the × under the pointer while a general thinks, plans or is chosen", async () => {
    const p = await open(["economy", "war"]); p.write("one"); p.write("two"); const buttons = () => p.box.querySelectorAll("li").map((li) => li.querySelector("button")!), was = buttons(), same = () => buttons().map((b, i) => b === was[i]);
    p.models.economy.hold = true; await p.on(2); p.draw(); expect([p.rows()[0]!.querySelector(".st")!.textContent, ...same()]).toEqual(["thinking", true, true]);
    p.models.economy.next.push({ plan: "metal first" }); await p.let("economy"); await p.on(1); p.draw(); expect([p.rows()[0]!.querySelector(".plan")!.textContent, ...same()]).toEqual(["metal first", true, true]);
    p.choose(1); expect([p.rows()[1]!.className.includes("on"), ...same()]).toEqual([true, true, true]);
    was[0]!.click(); p.draw(); expect(p.text("li span")).toEqual(["two"]); p.sim.over = { winner: 0 }; p.draw(); expect([p.text("li span"), p.text("li button")]).toEqual([["two"], []]);
  });
  describe("while a button of the mouse or a finger is down on it", () => {
    const now = performance.now.bind(performance); let later = 0; beforeEach(() => { later = 0; performance.now = () => now() + later; }); afterAll(() => { performance.now = now; });
    /** Down on the first × while everything above it and in the talk becomes another. */
    const press = async (more: (p: Awaited<ReturnType<typeof open>>) => void = () => {}) => {
      const p = await open(["economy", "war"]); p.write("one"); p.choose(1); p.write("two"); p.write("three"); const all = () => { p.draw(); return p.box.textContent; }, was = all(), x = p.box.querySelectorAll("li")[1]!.querySelector("button")!;
      win.fire("pointerdown", { target: x }); p.models.economy.next.push({ plan: "metal first, then solar panels at home", say: "Enemy at F7.", done: [1] }); await p.on(3); more(p); return { ...p, x, was, all };
    };
    test("nothing on it moves until the click has been dealt with, and then it is up to date at once", async () => {
      const p = await press(); expect(p.all()).toBe(p.was); expect(p.g("economy").plan).toBe("metal first, then solar panels at home");
      win.fire("pointerup", { target: p.x }); expect(p.all()).toBe(p.was); // with a finger the click comes later than this
      p.x.click(); win.fire("click", { target: p.x }); p.draw(); expect([p.text("li span"), p.rows()[0]!.querySelector(".plan")!.textContent, p.text(".place")]).toEqual([["three"], "metal first, then solar panels at home", ["F7"]]); expect(p.g("war").orders.map((o) => o.words)).toEqual(["three"]);
    });
    test("a click on a name lets it go too, though it goes no further", async () => { const p = await press(); win.fire("click", { target: p.rows()[0] }, true); expect(p.all()).not.toBe(p.was); });
    test("it stays still for a second at most when nobody hears the release, and no longer when the system takes the finger", async () => {
      const p = await press(); later = 900; expect(p.all()).toBe(p.was); later = 1001; expect(p.all()).not.toBe(p.was); p.panel.close();
      const q = await press(); win.fire("pointercancel", { target: doc.body }); expect(q.all()).toBe(q.was); win.fire("pointercancel", { target: q.x }); expect(q.all()).not.toBe(q.was);
    });
    test("it keeps its height meanwhile, also when the card of an opponent below it grows", async () => {
      const p = await press(), { style } = p.box as unknown as { style: { flex?: string; height?: string } }, size = () => { p.draw(); return [style.flex, style.height]; };
      expect(size()).toEqual(["none", "56px"]); win.fire("click", { target: p.x }); expect(size()).toEqual(["", ""]);
    });
    test("a press beside it holds nothing", async () => { const p = await open(["war"]); win.fire("pointerdown", { target: doc.body }); p.write("one"); expect(p.text("li span")).toEqual(["one"]); });
    test("the match can end meanwhile, and then a click on a name leads to no field", async () => {
      const p = await press((q) => { q.sim.over = { winner: 0 }; }); expect(p.all()).toBe(p.was); p.rows()[0]!.mouse(); expect([doc.activeElement === p.field, p.enter()]).toEqual([false, false]);
      win.fire("click", { target: p.rows()[0] }); p.draw(); expect([p.text("li button"), p.box.querySelector("form")!.hidden, p.box.querySelector("label")!.hidden]).toEqual([[], true, true]);
    });
  });
  test("a ninth order pushes the oldest off the list", async () => {
    const p = await open(["war"]), n = (from: number) => Array.from({ length: 8 }, (_, i) => `order ${from + i}`); for (const o of n(1)) p.write(o); expect(p.text("li span")).toEqual(n(1)); p.write("order 9"); expect(p.text("li span")).toEqual(n(2));
    p.box.querySelector("li button")!.click(); p.draw(); expect(p.text("li span")).toEqual(n(3).slice(0, 7));
  });
  test("sends what the pointer is at and what is selected, as it was when the field got the focus", async () => {
    const p = await open(["war"]), at = (x: number, z: number) => sectorOf(x, z, p.sim.map.size), { x, z } = p.cam;
    p.write("hold"); p.ctl.pointed = { x: 900, z: 900 }; p.ctl.selection = [p.mine.tank, p.units[1].jarl]; p.field.focus(); p.ctl.pointed = { x: 5, z: 5 }; p.ctl.selection = []; p.field.value = "go here"; (p.box.querySelector("form") as unknown as { onsubmit(e: object): void }).onsubmit({ preventDefault() {} });
    p.ctl.pointed = { x: -50, z: 5 }; p.write("beside the map"); p.draw();
    expect(p.g("war").orders.map((o) => o.text)).toEqual([`hold (I look at ${at(x, z)})`, `go here (my pointer is at ${at(900, 900)}; I have selected #${p.mine.tank.id} ${p.mine.tank.def.id})`, `beside the map (I look at ${at(x, z)})`]);
    expect(p.text("li span")).toEqual(["hold", "go here", "beside the map"]);
  });
  describe("what 'here' means", () => {
    const M3 = { x: 900, z: 900 }, start = async () => { const p = await open(["economy", "war"]), at = sectorOf(M3.x, M3.z, p.sim.map.size); p.ctl.pointed = M3; p.enter(); p.field.value = "go here"; return { ...p, first: `go here (my pointer is at ${at})`, later: `go here (I look at ${sectorOf(p.cam.x, p.cam.z, p.sim.map.size)})` }; };
    test("stays while one writes, also when another general is chosen", async () => {
      const p = await start(); p.ctl.pointed = null; p.choose(1); expect(doc.activeElement === p.field).toBe(true); p.send(); expect(p.g("war").orders.map((o) => o.text)).toEqual([p.first]);
    });
    test("stays when one was away in another window, where the page keeps what has the focus", async () => {
      const p = await start(); p.ctl.pointed = null; p.field.onblur?.(); p.field.onfocus!(); p.send(); expect(p.g("economy").orders.map((o) => o.text)).toEqual([p.first]);
    });
    test("is taken again when one has left the field, also with a text in it", async () => {
      const leave: [string, (p: Awaited<ReturnType<typeof start>>) => void][] = [["Esc", (p) => (p.field as unknown as { onkeydown(e: object): void }).onkeydown({ key: "Escape", preventDefault() {}, stopPropagation() {} })], ["the map", () => win.fire("pointerdown", { target: doc.body })], ["another button", (p) => p.box.querySelector(".fold")!.mouse()]];
      for (const [how, go] of leave) { const p = await start(); go(p); p.ctl.pointed = null; p.enter(); p.send(); expect([how, ...p.g("economy").orders.map((o) => o.text)]).toEqual([how, p.later]); p.panel.close(); }
      const p = await start(); p.send(); p.ctl.pointed = null; p.enter(); p.field.value = "go here"; p.send(); expect(p.g("economy").orders.map((o) => o.text)).toEqual([p.first, p.later]);
    });
    test("goes along when the button sends it", async () => { const p = await start(); p.ctl.pointed = null; p.box.querySelector("form button")!.mouse(); p.send(); expect(p.g("economy").orders.map((o) => o.text)).toEqual([p.first]); });
  });
  test("only a name and Enter chooses that general, and is no order", async () => {
    const p = await open(["economy", "war"]); for (const [text, to] of [["Tyr", "Tyr"], ["njord!", "Njord"], ["Tyr, ", "Tyr"]] as const) { p.write(text); expect([p.field.placeholder, p.field.value]).toEqual([`To ${to}: press Enter`, ""]); }
    expect([p.staff.generals.flatMap((v) => v.orders.map((o) => o.words)), p.staff.log]).toEqual([[], []]);
    p.write("hold"); p.write("Njord, more power"); expect(p.field.placeholder).toBe("To Tyr: press Enter"); expect(p.g("war").orders.map((o) => o.words)).toEqual(["hold"]);
  });
  test("a place in the talk takes the camera there, and what is no place is text", async () => {
    const p = await open(["war"]), [spot] = p.sim.map.spots, { tank } = p.mine; p.staff.write("say", "Tyr", `from F7 to m1 with #${tank.id}, not #9999, m99, Q3 or F17`); p.draw();
    expect(p.text(".place")).toEqual(["F7", "m1", `#${tank.id}`]); for (const b of p.box.querySelectorAll(".place")) b.click();
    expect(p.flown.length).toBe(3); expect(p.flown[1]!.slice(0, 2)).toEqual([spot!.x, spot!.z]); expect(p.flown[2]!.slice(0, 2)).toEqual([tank.x, tank.z]);
    expect(p.text(".say")[0]).toBe(`Tyr: from F7 to m1 with #${tank.id}, not #9999, m99, Q3 or F17`);
  });
  test("says when an answer to an order has led to none, and shows what they ask of each other", async () => {
    const p = await open(["economy", "war"]); p.write("take the north"); p.models.economy.next.push({ say: "At once.", ask: [{ to: "Tyr", text: "one scout" }] }); await p.on(3); p.draw();
    expect(p.text(".talk p")).toEqual(["You to Njord: take the north", "Njord: At once. No order given yet.", "Njord to Tyr: one scout"]);
  });
  test("gives back what has been taken", async () => {
    const p = await open(["war"]), hand = p.box.querySelector(".hand")!; expect(hand.hidden).toBe(true); p.move(p.mine.tank); p.draw(); expect([hand.hidden, hand.textContent]).toEqual([false, "1 unit follows you. Give back"]); hand.click(); p.draw(); expect([hand.hidden, p.staff.taken]).toEqual([true, 0]);
  });
  test("Enter goes to the field from anywhere but another field, a dialog or a key held down", async () => {
    const p = await open(["war"]), other = { closest: (what: string) => (what.includes("input[type=text]") ? {} : null) };
    expect([p.enter({ target: other }), p.enter({ repeat: true }), p.enter({ key: "a" }), doc.activeElement === doc.body]).toEqual([false, false, false, true]);
    expect([p.enter(), doc.activeElement === p.field]).toEqual([true, true]);
    p.write("go"); expect([doc.activeElement === doc.body, p.field.value]).toEqual([true, ""]);
    p.panel.close(); expect(p.enter()).toBe(false);
  });
  test("Esc and a tap outside leave the field and keep the text, and Esc does nothing else", async () => {
    const p = await open(["war"]), done: string[] = [], field = p.field as unknown as { onkeydown(e: object): void }, esc = { key: "Escape", preventDefault: () => done.push("prevented"), stopPropagation: () => done.push("stopped") };
    p.field.focus(); p.field.value = "half"; field.onkeydown(esc); expect([doc.activeElement === doc.body, p.field.value, done]).toEqual([true, "half", ["prevented", "stopped"]]);
    p.field.focus(); win.fire("pointerdown", { target: p.rows()[0] }); expect(doc.activeElement === p.field).toBe(true); win.fire("pointerdown", { target: doc.body }); expect([doc.activeElement === doc.body, p.field.value, p.g("war").orders.length]).toEqual([true, "half", 0]);
  });
  test("the match goes slowly while one writes, until that is turned off, and it is remembered", async () => {
    const p = await open(["war"]); expect(p.panel.slow).toBe(false); p.field.focus(); expect(p.panel.slow).toBe(true); p.field.blur(); expect(p.panel.slow).toBe(false);
    const box = p.box.querySelector("label input")!; expect(box.checked).toBe(true); box.checked = false; box.onchange!(); p.field.focus(); expect(p.panel.slow).toBe(false);
    p.panel.close(); const again = await open(["war"]); again.field.focus(); expect(again.panel.slow).toBe(false);
  });
  test("folds and unfolds, is remembered, and begins folded on a touch screen", async () => {
    const folded = (p: { box: El }) => p.box.className.split(" ").includes("folded"), p = await open(["war"]); expect(folded(p)).toBe(false);
    p.box.querySelector(".fold")!.click(); expect(folded(p)).toBe(true); p.panel.close(); const again = await open(["war"]); expect(folded(again)).toBe(true); again.box.querySelector(".fold")!.click(); again.panel.close();
    touch = true; expect(folded(await open(["war"]))).toBe(false); kept.clear(); expect(folded(await open(["war"]))).toBe(true);
  });
  test("when the match is over the field goes and the talk stays", async () => {
    const p = await open(["war"]); p.write("hold"); p.move(p.mine.tank); p.draw(); p.sim.over = { winner: 0 }; p.draw();
    expect([p.box.querySelector("form")!.hidden, p.box.querySelector("label")!.hidden, p.box.querySelector(".hand")!.hidden, p.text("li button").length, p.panel.slow, p.enter()]).toEqual([true, true, true, 0, false, false]); expect(p.text(".me")).toEqual(["You to Tyr: hold"]);
  });
  describe("when the match ends while one writes", () => {
    const end = async () => { const p = await open(["economy", "war"]); p.field.focus(); p.field.value = "a"; p.sim.over = { winner: 0 }; p.draw(); p.draw(); return { ...p, there: () => { p.draw(); return [!p.box.querySelector("form")!.hidden, doc.activeElement === p.field]; } }; };
    test("the field stays, and the match goes at its own speed", async () => { const p = await end(); expect([...p.there(), p.field.value, p.panel.slow]).toEqual([true, true, "a", false]); });
    test("it also stays when only the window loses the focus", async () => { const p = await end(); p.field.onblur?.(); expect(p.there()).toEqual([true, true]); });
    test("it goes when one leaves it, and Enter sends nothing", async () => {
      const leave: [string, (p: Awaited<ReturnType<typeof end>>) => void][] = [["Enter", (p) => p.send()], ["Esc", (p) => (p.field as unknown as { onkeydown(e: object): void }).onkeydown({ key: "Escape", preventDefault() {}, stopPropagation() {} })], ["the map", () => win.fire("pointerdown", { target: doc.body })], ["a general", (p) => p.rows()[1]!.mouse()]];
      for (const [how, go] of leave) { const p = await end(), before = p.there(); go(p); expect([how, before, p.there(), p.staff.log.length, p.enter()]).toEqual([how, [true, true], [false, false], 0, false]); p.panel.close(); }
    });
  });
  test("touches the page only when something has changed", async () => {
    const p = await open(); p.write("hold"); let n = 0; const real = El.prototype.append; El.prototype.append = function (...k) { n++; return real.apply(this, k); };
    try { for (let i = 0; i < 20; i++) p.draw(); expect(n).toBe(0); p.staff.write("say", "Tyr", "Ready."); p.draw(); expect(n).toBeGreaterThan(0); } finally { El.prototype.append = real; }
  });
});

test("2: a general is told when what is in brackets after an order counts", async () => {
  const { PERSON } = await import("../src/ui/staff.ts"), { roleBrief, ROLES } = await import("../src/llm/role.ts"), brief = roleBrief(camp(["war"]).sim, 0, ROLES[2]!, ROLES, PERSON);
  expect(brief).toMatch(/brackets.*which units are selected.*counts only when the order points at something \("here", "there", "these"\)/);
});
test("where the card of a model stands beside the panel, both begin below metal and energy, as they do in a narrow window", async () => {
  const css = await Bun.file(new URL("../src/ui/style.css", import.meta.url)).text(), top = (rule: RegExp) => /[{ ]top: (\w+)/.exec(rule.exec(css)?.[1] ?? "")?.[1];
  expect([top(/max-width: 1100px\) \{ #top .*?#right (\{[^}]*\})/), top(/#right[^{}]*#llms > \*\) (\{[^}]*width: 468px[^}]*\})/)]).toEqual(["58px", "58px"]);
});
describe("the style sheet", () => {
  const sheet = () => Bun.file(new URL("../src/ui/style.css", import.meta.url)).text();
  test("folded, the panel shows the last line that is said to you, that you wrote or that the game tells you", async () => {
    const hidden = /\.staffed\.folded :is\([^{]*\.talk p:not\(([^)]+)\)/.exec(await sheet())![1]!, p = await open(["economy", "war"]);
    const shown = () => { p.draw(); const all = p.box.querySelector(".talk")!.querySelectorAll("p"); return all.filter((e) => (hidden === ":last-child" ? e === all.at(-1) : e.className.split(" ").includes(hidden.slice(1)))).map((e) => e.textContent); };
    p.staff.write("ask", "Njord to Tyr", "one scout"); expect(shown()).toEqual([]);
    p.staff.write("say", "Njord", "At once."); p.staff.write("ask", "Njord to Tyr", "two scouts"); expect(shown()).toEqual(["Njord: At once."]);
    p.write("hold"); p.staff.write("ask", "Tyr to Njord", "more metal"); expect(shown()).toEqual(["You to Njord: hold"]);
    p.staff.write("note", "Tyr", "does not answer: full"); for (let i = 0; i < 50; i++) p.staff.write("ask", "Tyr to Njord", `metal ${i}`); expect(shown()).toEqual(["Tyr does not answer: full"]);
  });
  test("folded, a line that is too long is cut at its end, with …", async () => {
    const css = await sheet(), rules = [...css.matchAll(/(\.staffed\.folded \.talk[^{]*)\{([^}]*)\}/g)].map((m) => m[2]!).join(";");
    expect([/-webkit-line-clamp: 2/.test(rules), /max-height: \d/.test(rules)]).toEqual([true, false]);
  });
  test("where there is no room the talk gives way before the orders in force, and your own panel before the card of the opponent", async () => {
    const css = await sheet(), shrinks = (rule: string) => Number(new RegExp(`(?:^|[}\\s])${rule.replace(/[.#>]/g, "\\$&")} \\{[^}]*?flex: \\d+ (\\d+)`, "m").exec(css)![1]); // how much of what is missing a thing takes on itself, for each pixel of it
    expect(shrinks(".staffed > .talk") / shrinks(".staffed > .gens")).toBeGreaterThan(1000); expect(shrinks("#staff") / shrinks("#right:has(#staff:not([hidden])) #llms".replace(/[()[\]]/g, "\\$&"))).toBeGreaterThan(1000);
  });
  test("the start screen begins at its top when it is higher than the window", async () => { expect(/#menu \{[^}]*align-content: ([^;]+);/.exec(await sheet())![1]).toBe("safe center"); });
});
