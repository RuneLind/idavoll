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
  test("there is too little room as soon as a list scrolls or a talk has less than four lines, but not when old talk goes", () => { expect([lacks(1370, parts), lacks(1194, parts), lacks(1193, parts), lacks(80, [talk(210)]), lacks(100, [talk(210)]), lacks(-1, [])]).toEqual([false, false, true, true, false, true]); });
});

describe("the column on the page", () => {
  const g = globalThis as Record<string, unknown>, NAMES = ["document", "innerWidth", "innerHeight"], was = NAMES.map((k) => Object.getOwnPropertyDescriptor(g, k));
  afterAll(() => NAMES.forEach((k, i) => (was[i] ? Object.defineProperty(g, k, was[i]!) : delete g[k])));
  /** As much of an element as the column measures. */
  class Thing {
    kids: Record<string, Thing> = {}; children: Thing[] = []; style = { maxHeight: "", set: {} as Record<string, string>, getPropertyValue(k: string) { return this.set[k] ?? ""; }, setProperty(k: string, v: string) { this.set[k] = v; } };
    constructor(public className = "", public full = 0, public place: () => [top: number, right: number] = () => [0, 0], public there = true) {}
    get classes() { return this.className.split(" ").filter(Boolean); }
    classList = { contains: (c: string) => this.classes.includes(c), add: (c: string) => this.classList.toggle(c, true), remove: (c: string) => this.classList.toggle(c, false), toggle: (c: string, on: boolean) => { this.className = [...this.classes.filter((k) => k !== c), ...(on ? [c] : [])].join(" "); } };
    get high(): number { return Math.min(this.full + Object.values(this.kids).reduce((s, k) => s + k.high, 0), parseFloat(this.style.maxHeight) || Infinity); }
    get scrollHeight() { return this.full; } scrollTop = 0;
    getClientRects() { return this.there ? [1] : []; }
    getBoundingClientRect() { const [top, right] = this.place(), height = this.there ? this.high : 0; return { top, right, left: right - 296, height, bottom: top + height }; }
    querySelector(q: string) { return this.kids[q] ?? null; }
    querySelectorAll(q: string): Thing[] { return this.kids[q] ? [this.kids[q]!] : []; }
  }
  let ids: Record<string, Thing>, active: { matches(): boolean } | null;
  /** A panel or a card: 140 pixels that are always whole, a talk and a list. */
  const panel = (talk: number, list: number, place: Thing["place"], classes = "staffed") => { const t = new Thing(classes, 140, place); t.kids = { ".talk > div": new Thing("", talk), ".gens": new Thing("", list) }; return t; };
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
  test("without a card there is nothing to put beside it", async () => { ids.llms!.children = []; own.kids[".gens"]!.full = 900; expect((await column())()).toBe(false); });
  test("ends above the buttons for a finger, until your panel is open or the card shows its plans", async () => {
    own.there = false; ids.touch!.there = true; card.place = () => [58, 1430]; const now = await column(); now(); expect(ids.hud!.classList.contains("atop")).toBe(false); expect(58 + card.high).toBeLessThanOrEqual(329);
    card.classList.add("open"); now(); expect(ids.hud!.classList.contains("atop")).toBe(true); expect(high(card)[0]).toBe(150);
  });
  test("tells the style sheet where the clock ends", async () => { const now = await column(); now(); expect(ids.hud!.style.set["--below"]).toBe("76px"); ids.clock!.full = 105; now(); expect(ids.hud!.style.set["--below"]).toBe("113px"); });
});

describe("the style sheet", () => {
  const rules = async () => { const css = (await Bun.file(new URL("../src/ui/style.css", import.meta.url)).text()).replace(/\/\*.*?\*\//gs, ""); return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({ who: m[1]!.trim(), what: m[2]!.trim() })); };
  test("does not say how high anything in the column is", async () => {
    const own = (await rules()).filter((r) => /#right|#staff|#llms|\.staffed|\.llm\b|\.told/.test(r.who) && !/#graphs|#toasts|#stall|label|\.place|\.gen .*button|li button/.test(r.who)); expect(own.length).toBeGreaterThan(20);
    expect(own.filter((r) => /(^|[; ])(min-|max-)?height:/.test(r.what)).map((r) => r.who)).toEqual([]);
  });
  test("puts the graphs below the clock, however high it is", async () => { const all = (await rules()).filter((r) => /#graphs$/.test(r.who) && /left: 10px/.test(r.what)); expect(all).toHaveLength(1); expect(all[0]!.what).toContain("top: calc(var(--below) + 8px)"); });
  test("moves the warning of too little metal out from under a card beside your panel, with a mouse too", async () => {
    const css = await Bun.file(new URL("../src/ui/style.css", import.meta.url)).text(), lines = css.split("\n"), at = lines.findIndex((l) => /^[^ @].*#stall \{ left: max\(0px/.test(l)); // on a line of its own: in no @media
    expect(at).toBeGreaterThan(0);
  });
});
