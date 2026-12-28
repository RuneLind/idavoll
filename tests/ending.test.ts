/** The end of a match for somebody who writes to a model, or holds something down, with the real fields and the real controls. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { StrategicCamera } from "../src/render/camera.ts";
import { ModelSide } from "../src/llm/top.ts";
import { Doc, El } from "./page.ts";
import { voices } from "./sides.ts";
import { camp } from "./staff.ts";

/** The canvas, which has the focus only while somebody plays with it. */
class Canvas extends El {
  private on = new Map<string, (e: object) => void>();
  override addEventListener(kind: string, f: (e: object) => void) { this.on.set(kind, f); }
  fire(kind: string, e: object) { this.on.get(kind)?.(e); }
  setPointerCapture() {}
}
let doc: Doc, win: Doc, ids: Map<string, El>, canvas: Canvas;
const g = globalThis as Record<string, unknown>, NAMES = ["document", "window", "matchMedia", "localStorage", "getSelection", "innerWidth", "innerHeight"], was = NAMES.map((k) => Object.getOwnPropertyDescriptor(g, k)), set = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, value });
beforeEach(() => {
  doc = new Doc(); win = new Doc(); ids = new Map(); canvas = new Canvas("canvas"); canvas.tabIndex = -1;
  const put = (id: string, up: El) => { const e = Object.assign(new El("section"), { id }); ids.set(id, e); up.append(e); return e; }, hud = put("hud", doc.body);
  for (const id of ["staff", "enter", "enter-does", "llms", "quit"]) put(id, hud); hud.append(canvas); for (const id of ["controls", "tree", "end"]) put(id, doc.body);
  set("document", Object.assign(doc, { getElementById: (id: string) => ids.get(id) })); set("window", win); set("matchMedia", () => ({ matches: false })); set("localStorage", { getItem: () => null, setItem() {} }); set("getSelection", () => null); set("innerWidth", 800); set("innerHeight", 600);
});
afterAll(() => NAMES.forEach((k, i) => (was[i] ? Object.defineProperty(g, k, was[i]!) : delete g[k])));

type Where = "nowhere" | "to the generals" | "to the opponent";
const MS = 50;
/** A match of a person with generals against a model, which is over at 0. */
async function match(where: Where) {
  const { StaffPanel } = await import("../src/ui/staff.ts"), { Card } = await import("../src/ui/card.ts"), { Controls } = await import("../src/input/controls.ts"), { Ending } = await import("../src/ui/ending.ts");
  const c = camp(), { sim } = c, moved: string[] = [], opponent = new ModelSide(sim, 1, { model: "claude-opus-5-6", effort: "low", style: "", gap: 10, wait: false, generals: [] }, null, voices().open(() => sim.tick));
  const cam = { unitsPerPixel: 1, dist: 200, w: 800, h: 600, free: 0, x: 0, z: 0, pick: (x: number, z: number) => ({ x, z }), project: (x: number, _: number, z: number) => ({ x, y: z, behind: false, scale: 1 }), bounds: () => ({ x0: 0, z0: 0, x1: 1e4, z1: 1e4 }), pan: () => moved.push("pan"), zoom: () => moved.push("zoom"), orbit() {}, straighten() {} } as unknown as StrategicCamera;
  const ctl = new Controls(sim, { cam } as never, canvas as never, 0, { scroll: "pan", zoomSpeed: 1 }, { speed() {}, pause() {}, help() {}, tree() {}, full() {}, changed() {}, keep() {}, sound() {} });
  const panel = new StaffPanel(sim, { cam } as never, ctl, c.staff), card = new Card(sim, { cam } as never, ctl, opponent, "Opus 5.6"), box = card.box as unknown as El; ids.get("llms")!.append(box);
  let now = 0, counted = 0; const ending = new Ending(ctl, () => { counted = now; }), staff = ids.get("staff")!, field = where === "to the opponent" ? box.querySelector("form input")! : staff.querySelector("form input")!, form = field.up! as El & { onsubmit(e: object): void };
  const frame = () => { panel.update(); card.update(); ctl.update(MS / 1000); if (sim.over) ending.look(now); }, end = ids.get("end")!, stop = { preventDefault() {}, stopPropagation() {} };
  const at = (x: number, y: number, more: object) => ({ clientX: x, clientY: y, button: 0, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, pointerId: 1, target: canvas, ...more }), touch = (kind: string, x: number, y: number, more: object = {}) => { const e = at(x, y, more); if (kind === "pointerdown") canvas.fire(kind, e); win.fire(kind, e); };
  const key = (k: string, target: El = doc.activeElement) => { const e = { key: k, target, isComposing: false, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...stop }; (target as unknown as { onkeydown?(e: object): void }).onkeydown?.(e); doc.fire("keydown", e); win.fire("keydown", { ...e, target: Object.assign(target, {}) }); };
  sim.step(); frame();
  if (where !== "nowhere") { field.focus(); field.value = "well pl"; }
  sim.over = { winner: 0 };
  return {
    sim, ctl, field, end, form, box, staff, moved, key, touch, stop, ending,
    /** The match goes on, or what is left of it, until then. @returns when it was counted, and when the last screen opened */
    until(ms: number) { let opened = 0; for (; now <= ms; now += MS) { frame(); if (end.open && !opened) opened = now; } return [counted, opened]; },
    sent: () => [c.talk("me").length, opponent.top!.log.length], there: () => (frame(), [!form.hidden, doc.activeElement === field, field.value]),
    /** what moves the view, draws or selects from now on */ goes: () => { moved.length = 0; const sel = [...ctl.overlay.selected].join(); touch("pointermove", 560, 460); touch("pointermove", 620, 520); touch("pointermove", 90, 90, { pointerType: "touch", pointerId: 2 }); touch("pointermove", 660, 590, { pointerType: "touch" }); ctl.update(0.5); const line = !!ctl.overlay.line, drawn = !!ctl.box; for (const button of [0, 2]) touch("pointerup", 700, 600, { button }); return [moved.length, drawn, line, [...ctl.overlay.selected].join() !== sel]; },
    close() { ending.close(); panel.close(); ctl.dispose(); },
  };
}
type Match = Awaited<ReturnType<typeof match>>;

const LEAVE: Record<string, (m: Match) => void> = {
  Enter: (m) => m.form.onsubmit(m.stop), Esc: (m) => m.key("Escape", m.field), Send: (m) => { m.form.querySelector("button")!.mouse(); m.form.onsubmit(m.stop); },
  "the map": (m) => { m.touch("pointerdown", 400, 300); m.touch("pointerup", 400, 300); }, "a finger on the map": (m) => { m.touch("pointerdown", 400, 300, { pointerType: "touch" }); m.touch("pointerup", 400, 300, { pointerType: "touch" }); },
  "a name": (m) => m.staff.querySelectorAll(".gen")[1]!.mouse(),
};
const HOLD: Record<string, (m: Match) => void> = {
  nothing: () => {}, "an arrow key": (m) => m.key("ArrowLeft", canvas),
  "a box": (m) => { m.touch("pointerdown", 10, 10); m.touch("pointermove", 500, 400); }, "the right button": (m) => { m.touch("pointerdown", 100, 100, { button: 2 }); m.touch("pointermove", 500, 400); },
  "one finger": (m) => { m.touch("pointerdown", 100, 100, { pointerType: "touch" }); m.touch("pointermove", 180, 180, { pointerType: "touch" }); }, "two fingers": (m) => { for (const pointerId of [1, 2]) m.touch("pointerdown", pointerId * 100, 100, { pointerType: "touch", pointerId }); },
};

describe("the last screen of a match", () => {
  for (const held of Object.keys(HOLD)) test(`comes 2.6 seconds after the end when nobody writes, and lets go of ${held}`, async () => { const m = await match("nowhere"); m.until(2400); HOLD[held]!(m); expect([m.until(4000), m.goes()]).toEqual([[2600, 2600], [0, false, false, false]]); m.close(); });
  for (const where of ["to the generals", "to the opponent"] as const) describe(`for somebody who writes ${where}`, () => {
    test("waits for as long as that takes, also when only the window loses the focus, but the match is counted", async () => { const m = await match(where); expect([m.until(2500), m.ctl.overlay.viewer, m.until(3000), m.ctl.overlay.viewer]).toEqual([[0, 0], 0, [2600, 0], -1]); win.fire("blur"); m.field.onblur?.(); expect([m.until(60_000), m.there()]).toEqual([[2600, 0], [true, true, "well pl"]]); m.close(); });
    for (const [how, leave] of Object.entries(LEAVE)) for (const [held, hold] of Object.entries(HOLD)) test(`comes a second after they have left the field by ${how}, sends nothing and lets go of ${held}`, async () => {
      const m = await match(where); m.until(5000); leave(m); expect(m.there().slice(0, 2)).toEqual([false, false]); m.until(5500); hold(m);
      expect([m.until(5900), m.until(8000), m.sent(), m.goes()]).toEqual([[2600, 0], [2600, 6000], [0, 0], [0, false, false, false]]); m.close();
    });
    test("waits a whole second when they leave the field just before it would come", async () => { const m = await match(where); m.until(2500); LEAVE.Esc!(m); expect(m.until(8000)).toEqual([2600, 3500]); m.close(); });
    test("waits again when they are back in the field within that second", async () => { const m = await match(where); m.until(5000); m.field.blur(); m.field.focus(); m.until(5500); expect(m.until(9000)).toEqual([2600, 0]); m.close(); });
    test("never comes when they go to the menu, neither before it is counted nor after", async () => { for (const ms of [1000, 5000]) { const m = await match(where); m.until(ms); m.field.blur(); m.ending.close(); expect(m.until(9000)).toEqual([ms < 2600 ? 0 : 2600, 0]); m.close(); } });
    test("Esc leaves the field and keeps what is in it, while the match goes on too", async () => { const m = await match(where); m.sim.over = null; m.key("Escape", m.field); expect(m.there()).toEqual([true, false, "well pl"]); m.close(); });
  });
  test("leaves no field on the card of the opponent, and no time to a next report", async () => { const m = await match("to the opponent"), st = () => m.box.querySelector(".st")!.textContent; m.sim.over = null; m.until(0); expect(st()).toStartWith("next report in"); m.sim.over = { winner: 0 }; m.until(500); expect([st(), m.form.hidden]).toEqual(["", false]); m.field.blur(); m.until(600); expect(m.form.hidden).toBe(true); m.close(); });
  test("does not wait for a page that is hidden, which has no frames, when nobody writes", async () => { const m = await match("nowhere"); m.until(0); await Bun.sleep(2700); expect(m.end.open).toBe(true); m.close(); });
  test("closes the controls and the tech tree, which would lie under it", async () => { const m = await match("nowhere"); for (const id of ["controls", "tree"]) ids.get(id)!.open = true; m.until(3000); expect(["controls", "tree", "end"].map((id) => ids.get(id)!.open)).toEqual([false, false, true]); m.close(); });
  test("has the focus itself, so that an Enter or a space that comes just then presses no button of it", async () => {
    const tag = /<dialog id="end"[^>]*>/.exec(await Bun.file(new URL("../index.html", import.meta.url)).text())![0]; expect([tag.includes('tabindex="-1"'), tag.includes("autofocus")]).toEqual([true, true]); // without the first it cannot have it
    const m = await match("nowhere"); m.end.tabIndex = -1; m.until(3000); expect(doc.activeElement).toBe(m.end); m.close();
  });
});
