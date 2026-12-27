import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { lacks, share, type Part } from "../src/ui/column.ts";

const talk = (want: number): Part => ({ kind: "talk", want }), list = (want: number, one = 160): Part => ({ kind: "list", want, one }), report = (want: number): Part => ({ kind: "report", want });
describe("who gives way in the column", () => {
  // the opponent's talk and list, then your own
  const parts = [talk(150), list(500), talk(210), list(510)], left = (short: number) => share(150 + 500 + 210 + 510 - short, parts);
  test("all have what they want when there is room", () => { expect(left(0)).toEqual([150, 500, 210, 510]); expect(left(-300)).toEqual([150, 500, 210, 510]); });
  test("first the talk of the opponent, then yours, each down to its last four lines", () => { expect(left(40)).toEqual([110, 500, 210, 510]); expect(left(58)).toEqual([92, 500, 210, 510]); expect(left(100)).toEqual([92, 500, 168, 510]); });
  test("then the list of the opponent and at last yours, each down to one general with its orders", () => { expect(left(176 + 200)).toEqual([92, 300, 92, 510]); expect(left(176 + 340)).toEqual([92, 160, 92, 510]); expect(left(176 + 440)).toEqual([92, 160, 92, 410]); });
  test("where that is not enough the lists go on to a few lines, and only then the talks to one", () => { expect(left(176 + 340 + 350 + 64)).toEqual([92, 96, 92, 160]); expect(left(176 + 340 + 350 + 128 + 68)).toEqual([24, 96, 92, 96]); });
  test("the higher of two cards comes first, what has less than its least gives nothing, and an open report goes after the talks", () => {
    expect(share(520, [talk(210), list(300), talk(210), list(300)])).toEqual([92, 160, 92, 176]); expect(share(300, [talk(40), list(90, 50), talk(210), list(90, 50)])).toEqual([40, 78, 92, 90]); expect(share(600, [talk(210), report(300), list(300)])).toEqual([92, 208, 300]);
  });
  test("holds for any contents", () => {
    let n = 1; const any = (to: number) => (n = (n * 48271) % 2147483647) % to;
    for (let i = 0; i < 5000; i++) {
      const p = [talk(any(211)), list(50 + any(900), 50 + any(300)), talk(any(211)), list(50 + any(900), 50 + any(300))].map((q) => ({ ...q, one: q.one && Math.min(q.one, q.want) })), room = any(2000), high = share(room, p), wants = p.reduce((s, q) => s + q.want, 0), rolls = (k: number) => high[k]! < p[k]!.want;
      expect(high.every((h, k) => h >= 0 && h <= p[k]!.want)).toBe(true); expect(high.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(Math.min(room, wants));
      if (rolls(1) || rolls(3)) expect([high[0]! <= 92, high[2]! <= 92]).toEqual([true, true]);
      if (rolls(3)) expect(high[1]!).toBeLessThanOrEqual(p[1]!.one!); if (rolls(2)) expect(high[0]!).toBeLessThanOrEqual(92);
    }
  });
  test("nothing is ever less than 0 high, whatever was measured", () => { expect(share(0, [list(29, -42), talk(50)])).toEqual([0, 24]); expect(share(-50, [list(0, -42)])).toEqual([0]); });
  test("there is too little room as soon as a list scrolls or a talk has less than four lines, but not when old talk goes", () => { expect([lacks(1370, parts), lacks(1194, parts), lacks(1193, parts), lacks(80, [talk(210)]), lacks(100, [talk(210)]), lacks(-1, [])]).toEqual([false, false, true, true, false, true]); });
});

describe("the column on the page", () => {
  const g = globalThis as Record<string, unknown>, NAMES = ["document", "innerWidth", "innerHeight"], was = NAMES.map((k) => Object.getOwnPropertyDescriptor(g, k));
  afterAll(() => NAMES.forEach((k, i) => (was[i] ? Object.defineProperty(g, k, was[i]!) : delete g[k])));
  /** As much of an element as the column measures. */
  class Thing {
    kids: Record<string, Thing> = {}; uls: Thing[] = []; children: Thing[] = []; style = { maxHeight: "", set: {} as Record<string, string>, getPropertyValue(k: string) { return this.set[k] ?? ""; }, setProperty(k: string, v: string) { this.set[k] = v; } };
    constructor(public className = "", public full = 0, public place: () => [top: number, right: number] = () => [0, 0], public there = true) {}
    get classes() { return this.className.split(" ").filter(Boolean); }
    classList = { contains: (c: string) => this.classes.includes(c), add: (c: string) => this.classList.toggle(c, true), remove: (c: string) => this.classList.toggle(c, false), toggle: (c: string, on: boolean) => { this.className = [...this.classes.filter((k) => k !== c), ...(on ? [c] : [])].join(" "); } };
    get high(): number { return Math.min(this.full + Object.values(this.kids).reduce((s, k) => s + k.high, 0), /^\d/.test(this.style.maxHeight) ? parseFloat(this.style.maxHeight) : Infinity); } // less than 0 is no height, as in a browser
    get scrollHeight() { return this.full; } scrollTop = 0;
    getClientRects() { return this.there ? [1] : []; }
    getBoundingClientRect() { const [top, right] = this.place(), height = this.there ? this.high : 0; return { top, right, left: right - 296, height, bottom: top + height }; }
    querySelector(q: string) { return this.kids[q] ?? null; }
    querySelectorAll(q: string): Thing[] { return q === "ul" ? this.uls : this.kids[q] ? [this.kids[q]!] : []; }
  }
  let ids: Record<string, Thing>, active: { matches(): boolean } | null;
  /** A panel or a card: 140 pixels that are always whole, a talk and a list. */
  const panel = (talk: number, list: number, place: Thing["place"], classes = "staffed") => { const t = new Thing(classes, 140, place); t.kids = { ".talk > div": new Thing("", talk), ".gens": new Thing("", list) }; return t; };
  /** Gives the list a general without orders and one whose orders end 200 below its top. Folded, none of the orders is on the page, and the names and the last line are 29 and 40 high. */
  const orders = (t: Thing) => {
    const list = t.kids[".gens"]!, talk = t.kids[".talk > div"]!, folded = () => t.classList.contains("folded"); for (const [e, less] of [[list, 29], [talk, 40]] as const) { const all = e.full; Object.defineProperty(e, "full", { get: () => (folded() ? less : all) }); }
    list.place = () => [60, 1430]; list.uls = [0, 5].map((n) => { const ul = new Thing("", n && 100, () => (folded() ? [0, 0] : [n ? 160 : 100, 1430])); ul.children = Array.from({ length: n }, () => new Thing()); Object.defineProperty(ul, "there", { get: () => !folded() }); return ul; }); return t;
  };
  const tight = () => ids.hud!.classList.contains("tight"), high = (t: Thing) => [t.kids[".talk > div"]!.high, t.kids[".gens"]!.high];
  let own: Thing, card: Thing;
  beforeEach(() => {
    active = null; own = panel(100, 100, () => [8, 1430]); card = panel(150, 0, () => (tight() ? [58, 1126] : [16 + own.high, 1430])); card.kids[".gens"]!.there = false;
    ids = { hud: new Thing(), right: new Thing("", 708, () => [8, 1430]), staff: own, llms: Object.assign(new Thing(), { children: [card] }), graphs: new Thing("", 377, () => [0, 1430], false), touch: new Thing("", 226, () => [337, 1430], false), clock: new Thing("", 68, () => [8, 280]) };
    Object.assign(globalThis, { document: { getElementById: (id: string) => ids[id], get activeElement() { return active; } }, innerWidth: 1440, innerHeight: 900 });
  });
  const column = async () => { const { Column } = await import("../src/ui/column.ts"), c = new Column(); return () => { c.arrange(); return tight(); }; };
  test("is one as long as your orders fit, then the card goes beside your panel, and it stays there until something is folded", async () => {
    const now = await column(); expect(now()).toBe(false); own.kids[".gens"]!.full = 180; expect(now()).toBe(false); expect(high(card)[0]).toBeLessThan(150); expect(high(own)).toEqual([100, 180]);
    own.kids[".gens"]!.full = 500; expect(now()).toBe(true); expect(high(own)).toEqual([92, 476]); expect(high(card)[0]).toBe(150); own.kids[".gens"]!.full = 100; expect(now()).toBe(true); own.classList.add("folded"); expect(now()).toBe(false);
  });
  test("stays one while somebody writes", async () => { const now = await column(); expect(now()).toBe(false); active = { matches: () => true }; own.kids[".gens"]!.full = 500; expect(now()).toBe(false); active = null; expect(now()).toBe(true); });
  test("stands as it should for a new size at once, also while somebody writes, and a new order still moves nothing then", async () => {
    const now = await column(), size = (to: object, high: number) => { Object.assign(globalThis, to); ids.right!.full = high; }; own.kids[".gens"]!.full = 400; expect(now()).toBe(true); active = { matches: () => true };
    size({ innerHeight: 860 }, 668); expect(now()).toBe(true); const at = [...high(own), ...high(card)]; active = null; expect(now()).toBe(true); expect([...high(own), ...high(card)]).toEqual(at);
    active = { matches: () => true }; size({ innerHeight: 1200 }, 1008); expect(now()).toBe(false); own.kids[".gens"]!.full = 900; expect(now()).toBe(false); size({ innerWidth: 1300 }, 1008); expect(now()).toBe(true);
  });
  test("gives a folded card what it has, so that an open one beside it ends in the window, whichever of the two it is", async () => {
    for (const n of [0, 1]) {
      const cards: Thing[] = [0, 1].map((k) => orders(panel(300, 500, () => [k ? 16 + cards[0]!.high : 8, 1430], k === n ? "staffed folded" : "staffed open"))); ids.right!.full = 884; ids.llms!.children = cards; own.there = false; (await column())();
      expect(Math.max(...cards.map((c) => c.getBoundingClientRect().bottom))).toBeLessThanOrEqual(892); expect(high(cards[n]!)).toEqual([40, 29]); expect(high(cards[1 - n]!)[1]).toBeGreaterThan(200);
    }
  });
  test("takes the height off what is folded that it had when it was open", async () => {
    const one = orders(panel(300, 500, () => [8, 1430], "staffed open")); ids.llms!.children = [one]; own.there = false; ids.right!.full = 300; const now = await column(); now(); expect(one.kids[".gens"]!.style.maxHeight).toBe("96px"); one.className = "staffed folded"; now(); expect([one.kids[".gens"]!, one.kids[".talk > div"]!].map((e) => e.style.maxHeight)).toEqual(["", ""]);
  });
  test("keeps the first general that has orders whole in the list that gives way", async () => {
    card = orders(panel(150, 500, () => [16 + own.high, 1430], "staffed open")); ids.llms!.children = [card]; own.kids[".gens"]!.full = 300; active = { matches: () => true }; ids.right!.full = 2000; const now = await column(); now(); ids.right!.full = 870; expect(now()).toBe(false); expect(high(card)).toEqual([92, 201]); expect(high(own)[1]).toBe(197);
  });
  test("counts the graphs, and they go elsewhere when the cards need their room", async () => {
    own.there = false; card.place = () => [8, 1430]; card.kids[".gens"] = new Thing("", 400); const now = await column(); expect(now()).toBe(false); expect(high(card)[1]).toBe(400); ids.graphs!.there = true; expect(now()).toBe(true); expect(high(card)).toEqual([150, 400]); ids.graphs!.there = false; expect(now()).toBe(false);
  });
  test("gives the talk of a single model 150 pixels, and that of several 210", async () => { own.there = false; card.kids[".talk > div"]!.full = 400; const now = await column(); now(); expect(high(card)[0]).toBe(210); card.className = ""; now(); expect(high(card)[0]).toBe(150); });
  test("without a card there is nothing to put beside it", async () => { ids.llms!.children = []; own.kids[".gens"]!.full = 900; expect((await column())()).toBe(false); });
  test("ends above the buttons for a finger, until your panel is open or the card shows its plans", async () => {
    own.there = false; ids.touch!.there = true; card.place = () => [58, 1430]; const now = await column(); now(); expect(ids.hud!.classList.contains("atop")).toBe(false); expect(58 + card.high).toBeLessThanOrEqual(329);
    card.classList.add("open"); now(); expect(ids.hud!.classList.contains("atop")).toBe(true); expect(high(card)[0]).toBe(150);
  });
  test("tells the style sheet where the clock ends", async () => { const now = await column(); now(); expect(ids.hud!.style.set["--below"]).toBe("76px"); ids.clock!.full = 105; now(); expect(ids.hud!.style.set["--below"]).toBe("113px"); });
});

test("the column is shared out in every frame, after what is in it was written, but not while something in it is pressed", async () => {
  const frame = (await Bun.file(new URL("../src/main.ts", import.meta.url)).text()).split("private frame(")[1]!.split("\n  }\n")[0]!.split("\n"), at = (line: string) => frame.indexOf(`    ${line}`);
  expect(at("this.panel?.update();")).toBeGreaterThan(0); expect(at("this.hud.update(dt, { paused: this.paused, speed, waiting });")).toBeGreaterThan(0);
  expect(at("if (!this.panel?.held && !this.hud.held) this.column.arrange();")).toBeGreaterThan(Math.max(at("this.panel?.update();"), at("this.hud.update(dt, { paused: this.paused, speed, waiting });")));
});

describe("the style sheet", () => {
  const sheet = () => Bun.file(new URL("../src/ui/style.css", import.meta.url)).text();
  const rules = async () => { const css = (await sheet()).replace(/\/\*.*?\*\//gs, ""); return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({ who: m[1]!.trim(), what: m[2]!.trim() })); };
  /** What the sheet says last of one element, in a window so wide and so high. */
  const says = async (who: string, prop: string) => {
    const css = (await sheet()).replace(/\/\*.*?\*\//gs, ""), found: { media: string[]; what: string }[] = [], open: string[] = [];
    for (const [part, head] of css.matchAll(/([^{};]*)\{|\}|[^{};]+/g)) if (head !== undefined) open.push(head.trim()); else if (part === "}") open.pop(); else if (open.at(-1)?.split(/,\s*/).includes(who) && part.trim().startsWith(`${prop}:`)) found.push({ media: open.slice(0, -1), what: part.trim().slice(prop.length + 1).trim() });
    const holds = (media: string, width: number, finger: boolean, high: number) => media.replace("@media ", "").split(", ").some((one) => one.split(" and ").every((c) => (c.startsWith("(max-width: ") ? width <= parseInt(c.slice(12)) : c.startsWith("(max-height: ") ? high <= parseInt(c.slice(13)) : c === `(pointer: ${finger ? "coarse" : "fine"})`)));
    return (width: number, finger = false, high = 900) => found.filter((f) => f.media.every((m) => holds(m, width, finger, high))).at(-1)?.what;
  };
  test("ends the column above the panel of what is selected at every width, and lower for somebody who watches", async () => {
    // so many buttons beside each other: 6, 4 and 3 for a builder, 7 and 5 in a factory
    const wide = await says("#build", "width"), made = await says("#build:has(.rep)", "width"); expect([wide(1181), wide(1001), wide(1000), made(1181), made(1180)]).toEqual(["553px", "377px", "289px", "641px", "465px"]);
    // measured on the page: how far its highest panel for one type of unit reaches up from the lower edge. That of a Sindre has 8 more above 1250
    const needs = (w: number, finger: boolean) => (finger ? (w <= 900 ? 471 : 342) : w <= 740 ? 394 : w <= 920 ? 372 : w <= 1000 ? 340 : w <= 1250 ? 262 : 184);
    const end = await says(".played #right", "bottom"), watched = await says("#right", "bottom");
    for (const finger of [false, true]) for (let w = 700; w <= 1300; w++) { const high = parseFloat(end(w, finger)!); expect([w, finger, high >= needs(w, finger)]).toEqual([w, finger, true]); }
    expect([watched(800), watched(1300)]).toEqual(["8px", "8px"]);
  });
  /** The pixels of a length in the sheet, where these names stand for so much. */
  const px = (what: string, names: Record<string, number>) => new Function("min", "clamp", `return ${Object.entries(names).reduce((t, [k, v]) => t.replaceAll(k, String(v)), what).replace(/calc|px/g, "")}`)(Math.min, (a: number, b: number, c: number) => Math.max(a, Math.min(b, c))) as number;
  test("keeps the graphs below the clock off the box that says whose eyes one looks through, at every size", async () => {
    const top = await says(".tight #graphs", "top"), high = await says(".tight #graphs canvas", "height"), start = await says("#clock", "top"), all: string[] = [];
    for (const finger of [false, true]) for (let w = 700; w <= 1300; w += 10) for (let h = 640; h <= 1300; h++) {
      const at = top(w, finger, h)!; if (at === "auto") continue; // in the row along the lower edge
      // measured on the page: the clock is 68 high and 105 for a finger, the graphs are 171 without their pictures, and the box begins so far above the lower edge
      const below = parseFloat(start(w, finger)!) + (finger ? 105 : 68), names = { "var(--below)": below, "100dvh": h }, end = px(at, names) + 171 + 4 * px(high(w, finger, h)!, names); if (end > h - (finger ? 450 : 398)) all.push(`${w}x${h} ${finger}`);
    }
    expect(all).toEqual([]);
  });
  test("puts the card beside your panel to the right of the clock, however narrow the window is", async () => {
    const wide = await says("#hud.tight.played", "--wide"), clock = await says(":root", "--clock");
    for (const finger of [false, true]) for (let w = 700; w <= 1100; w++) { const c = parseFloat(clock(w, finger)!), one = px(wide(w, finger) ?? "230px", { "var(--clock)": c, "100vw": w }); expect([w, finger, w - 10 - (2 * one + 8) >= 10 + c]).toEqual([w, finger, true]); expect(one).toBeGreaterThan(175); }
  });
  test("leaves no place for a side without a card, nor for a talk without a line, and the map gets the clicks beside what is there", async () => {
    const all = await rules(), of = (who: string) => all.filter((r) => r.who.split(/,\s*/).includes(who)).map((r) => r.what).join(" "); expect(of("#llms:empty")).toBe("display: none;"); expect(of(".llm .talk:has(> div > div:empty)")).toBe("display: none;");
    expect(all.filter((r) => /#llms$/.test(r.who) && /display:/.test(r.what)).map((r) => r.who)).toEqual(["#llms"]); expect(of("#right")).toContain("pointer-events: none"); expect([of("#right > section"), of("#llms > *")].every((t) => t.includes("pointer-events: auto"))).toBe(true); expect(of("#llms")).not.toContain("pointer-events");
  });
  test("keeps the last line of a talk in sight", async () => { expect((await rules()).find((r) => r.who === ".llm .talk > div")!.what).toMatch(/overflow: auto.*flex-direction: column-reverse/); });
  test("does not say how high anything in the column is", async () => {
    const own = (await rules()).filter((r) => /#right|#staff|#llms|\.staffed|\.llm\b|\.told/.test(r.who) && !/#graphs|#toasts|#stall|label|\.place|\.gen .*button|li button/.test(r.who)); expect(own.length).toBeGreaterThan(20);
    expect(own.filter((r) => /(^|[; ])(min-|max-)?height:/.test(r.what)).map((r) => r.who)).toEqual([]);
  });
  test("puts the graphs below the clock, however high it is", async () => { const all = (await rules()).filter((r) => /#graphs$/.test(r.who) && /left: 10px/.test(r.what)); expect(all).toHaveLength(1); expect(all[0]!.what).toContain("top: calc(var(--below) + 8px)"); });
  test("moves the warning of too little metal out from under a card beside your panel, with a mouse too", async () => {
    const css = await sheet(), lines = css.split("\n"), at = lines.findIndex((l) => /^[^ @].*#stall \{ left: max\(0px/.test(l)); // on a line of its own: in no @media
    expect(at).toBeGreaterThan(0);
  });
});
