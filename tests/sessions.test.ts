import { expect, test } from "bun:test";
import type { Session } from "../server/providers.ts";
import { Sessions } from "../server/sessions.ts";

/** Conversations at a time that the test sets. A model answers when the test says so. */
function table() {
  let time = 1_000_000;
  const ended: string[] = [], waiting = new Map<string, () => void>(), all = new Sessions(() => time), ids = new Map<string, string>();
  const begin = (name: string): Session => ({ turn: () => new Promise((ok) => waiting.set(name, () => ok({} as never))), close: () => void ended.push(name) });
  return {
    all, ended, wait: (seconds: number) => { time += seconds * 1000; },
    /** Is there room for it? */
    open: (...names: string[]) => names.map((n) => { const id = all.open(() => begin(n)); if (id) ids.set(n, id); return !!id; }).every(Boolean),
    /** Gives it a report, and gives back how its answer comes. */
    ask: (name: string) => { const done = all.turn(ids.get(name)!, "r"); return async () => { waiting.get(name)!(); await done; }; },
    busy: (name: string) => all.get(ids.get(name)!)?.busy,
  };
}
const eight = (page: string) => Array.from({ length: 8 }, (_, i) => `${page}${i}`);

test("eight models of a match and eight of another page have room, and the next one ends none of them", () => {
  const t = table();
  expect(t.open(...eight("a"), ...eight("b"))).toBe(true);
  t.wait(10);
  expect([t.open("c"), t.ended]).toEqual([false, []]);
});
test("one that was used 59 seconds ago is not ended, and one that was used 61 seconds ago is", () => {
  const t = table(); t.open(...eight("a"), ...eight("b"));
  t.wait(59); expect([t.open("c"), t.ended]).toEqual([false, []]);
  t.wait(2); expect([t.open("c"), t.ended]).toEqual([true, ["a0"]]);
});
test("of those that may be ended, it is the one that has been left alone for longest", async () => {
  const t = table(); t.open(...eight("a")); t.wait(5); t.open(...eight("b")); t.wait(5);
  for (const n of ["a0", "a1", "a3"]) await t.ask(n)();
  t.wait(70); t.open("c", "d"); expect(t.ended).toEqual(["a2", "a4"]);
});
test("one that is thinking is never ended, however long it takes", async () => {
  const t = table(); t.open(...eight("a"), ...eight("b"));
  const answers = [...eight("a"), ...eight("b")].map(t.ask); t.wait(400);
  expect([t.busy("a0"), t.open("c")]).toEqual([true, false]); t.all.tidy(); expect(t.ended).toEqual([]);
  await answers[3]!(); expect([t.busy("a3"), t.open("c")]).toEqual([false, false]); // its minute begins with the answer
  t.wait(61); expect([t.open("c"), t.ended]).toEqual([true, ["a3"]]);
});
test("with room left, none is ended to make more", () => { const t = table(); t.open(...eight("a")); t.wait(200); t.open("b"); expect(t.ended).toEqual([]); });
test("those that nobody has used for five minutes are ended by the clean-up, and no others", () => {
  const t = table(); t.open("a"); t.wait(1); t.open("b"); t.wait(299.5); t.all.tidy(); expect(t.ended).toEqual(["a"]);
  t.wait(1); t.all.tidy(); expect(t.ended).toEqual(["a", "b"]);
});
test("when it is full and the new one cannot begin, nobody else has lost theirs", () => {
  const t = table(); t.open(...eight("a"), ...eight("b")); t.wait(61);
  expect(() => t.all.open(() => { throw new Error("no claude"); })).toThrow("no claude");
  expect(t.ended).toEqual([]); expect(t.busy("a0")).toBe(false);
  expect([t.open("c"), t.ended]).toEqual([true, ["a0"]]);
});
