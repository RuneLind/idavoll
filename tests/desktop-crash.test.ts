import { expect, test } from "bun:test";
import { Crash } from "../desktop/crash.ts";

const soon = () => Bun.sleep(5);
/** An app whose page has crashed. Each box and each load waits for the test to say how it goes. */
function app() {
  const boxes: { menu: boolean; answer: (a: "menu" | "quit") => void }[] = [], loads: { ok: (v?: unknown) => void; no: (e: Error) => void }[] = [];
  const a = { served: true, leaving: false, left: 0,
    ask: (menu: boolean) => new Promise<"menu" | "quit">((answer) => boxes.push({ menu, answer })),
    load: () => new Promise((ok, no) => loads.push({ ok, no })),
    leave: () => { a.leaving = true; a.left++; } };
  const crash = new Crash(a), menus = () => boxes.map((b) => b.menu);
  return { a, crash, boxes, loads, menus, gone: async () => { void crash.gone(); await soon(); }, answer: async (x: "menu" | "quit") => { boxes.at(-1)!.answer(x); await soon(); }, loaded: async () => { loads.at(-1)!.ok(); await soon(); }, failed: async () => { loads.at(-1)!.no(new Error("no page")); await soon(); } };
}

test("a crash gives one box, and the menu comes back", async () => {
  const t = app(); await t.gone();
  expect([t.menus(), t.crash.open, t.loads.length]).toEqual([[true], true, 0]);
  await t.answer("menu"); expect(t.loads.length).toBe(1);
  await t.loaded(); expect([t.menus(), t.crash.open, t.a.left]).toEqual([[true], false, 0]);
  await t.gone(); expect([t.menus(), t.crash.open]).toEqual([[true, true], true]); // it can crash again later
});

for (const [how, both] of [["and the load fails too", true], ["and the load never ends", false]] as const) test(`a crash on the way back to the menu gives one new box: it is reported ${how}`, async () => {
  const t = app(); await t.gone(); await t.answer("menu");
  await t.gone(); if (both) await t.failed();
  expect(t.menus()).toEqual([true, true]);
  await t.answer("menu"); await t.loaded();
  expect([t.menus(), t.loads.length, t.crash.open]).toEqual([[true, true], 2, false]);
});

test("a second report of the same crash gives no second box", async () => {
  const t = app(); await t.gone(); await t.gone(); expect(t.menus()).toEqual([true]);
});

test("without a server the box offers only to quit", async () => {
  const t = app(); t.a.served = false; await t.gone(); expect(t.menus()).toEqual([false]);
  await t.answer("quit"); expect([t.a.left, t.loads.length, t.crash.open]).toEqual([1, 0, false]);
});

for (const how of ["failed", "loaded"] as const) test(`a server that dies before the menu is back leaves only quitting, when the load ${how}`, async () => {
  const t = app(); await t.gone(); await t.answer("menu"); t.a.served = false;
  expect(t.crash.open).toBe(true); // so nobody is told to play on
  await t[how](); expect([t.menus(), t.crash.open]).toEqual([[true, false], true]);
});

test("an app that is leaving shows no box and loads nothing", async () => {
  const before = app(); before.a.leaving = true; await before.gone(); expect(before.menus()).toEqual([]);
  const during = app(); await during.gone(); during.a.leaving = true; await during.answer("menu"); expect([during.loads.length, during.a.left]).toEqual([0, 0]);
  const loading = app(); await loading.gone(); await loading.answer("menu"); loading.a.leaving = true; await loading.failed(); await loading.gone(); expect(loading.menus()).toEqual([true]);
});

test("a load that fails with the server there gives the box again, with the menu", async () => {
  const t = app(); await t.gone(); await t.answer("menu"); await t.failed();
  expect([t.menus(), t.crash.open]).toEqual([[true, true], true]);
});
