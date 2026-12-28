/** Whom a text to your generals is for: every kind of sentence that begins with a name, in English and in Norwegian. */
import { describe, expect, test } from "bun:test";
import type { RoleId } from "../src/llm/role.ts";
import { camp } from "./staff.ts";

const c = camp();
/** Who has it as an order, and in which words, with that one chosen, or "" for all. */
function told(text: string, who: RoleId | "" = "economy") {
  for (const g of c.staff.generals) g.orders = [];
  const only = c.staff.tell(who, text), got = c.staff.generals.flatMap((g) => g.orders.map((o) => [g.post.name, o.words] as const));
  return only ? `chooses ${only === "all" ? only : only.post.name}` : `${got.map(([name]) => name).join("+")}: ${[...new Set(got.map(([, words]) => words))].join(" / ")}`;
}
const CHOSEN: [RoleId | "", string][] = [["economy", "Njord"], ["war", "Tyr"], ["scouting", "Bragi"], ["", "Njord+Bragi+Tyr"]];
/** It is about Tyr, so it is for whoever is chosen, word for word. */
const about = (text: string) => { for (const [who, names] of CHOSEN) expect([text, names, told(text, who)]).toEqual([text, names, `${names}: ${text}`]); };
/** It is for Tyr, whoever is chosen. */
const forTyr = (text: string, words: string) => { for (const [who, names] of CHOSEN) expect([text, names, told(text, who)]).toEqual([text, names, `Tyr: ${words}`]); };

/** Words after a name that make a sentence one about that general. The first eight also begin a question to it. */
const EIGHT = { en: ["is", "was", "has", "had"], no: ["er", "var", "har", "hadde"] }, OTHERS = { en: ["needs", "wants", "asks", "asked", "says", "said", "got", "lost", "and", "or"], no: ["trenger", "vil", "spør", "ba", "ber", "sier", "fikk", "mistet", "og", "eller"] };
const YOU = { en: ["you"], no: ["du", "dere"] }, REST = { en: ["two engineers", "one at F7"], no: ["to ingeniører", "en ved F7"] };
/** How it can end: with a question mark in its first sentence, or without. */
const ASKS = ["?", " ?", "? ", "？", "؟", "?!", "!?", "? Tell me now.", "? Si fra.", "？今", " at 2.5 a second?", "?\nNow."], STATES = ["", ".", "!", ". Now?", "! Now?", ". What now? Tell me.", "\nNow?"];

describe("a text that begins with a name", () => {
  for (const lang of ["en", "no"] as const) {
    for (const word of [...EIGHT[lang], ...OTHERS[lang], ...EIGHT[lang].map((w) => w.toUpperCase())]) {
      const eight = EIGHT[lang].includes(word.toLowerCase());
      test(`and "${word}" is about that general${eight ? ", unless its first sentence asks" : ", also when it asks"}`, () => {
        for (const rest of REST[lang]) { for (const end of STATES) about(`Tyr ${word} ${rest}${end}`); for (const end of ASKS) if (eight) forTyr(`Tyr ${word} ${rest}${end}`, `${word} ${rest}${end}`); else about(`Tyr ${word} ${rest}${end}`); }
      });
      test(`and "${word} you" is for it, in whatever way it ends`, () => {
        for (const you of [...YOU[lang], ...YOU[lang].map((y) => y.toUpperCase())]) for (const end of ["", " angripe F7", " angripe F7?", " angripe F7. Now?", ", now", "?"]) forTyr(`Tyr ${word} ${you}${end}`, `${word} ${you}${end}`);
        for (const not of ["your", "youth", "dua", "derek", "durable"]) about(`Tyr ${word} ${not} tanks`); // only the whole word
      });
    }
  }
  test("and & or 's is about it", () => { for (const t of ["Tyr & Njord attack", "Tyr& Njord attack", "Tyr's tanks are slow", "Tyr’s tanks are slow?", "Tyr’S tanks"]) about(t); });
  test("and a comma, a colon, a dot or a mark is for it, whatever comes then", () => {
    for (const mark of [",", ":", " ,", " :", ".", "!", "?", " -", " –", "…"]) for (const rest of ["needs must", "is it safe", "trenger du noe", "er to tanks nok", "har alt", "and hurry", "attack F7", "I want two engineers"]) forTyr(`Tyr${mark} ${rest}`, rest);
  });
  test("and any other word is for it", () => { for (const rest of ["attack F7", "bare vent", "hardt mot F7", "village first", "order the tanks home", "island first", "isär", "'stop' them", "#12 goes home", "angrip F7?", "kan du angripe?", "are you there?", "hvor er du", "varsle meg", "bakover", "ganger"]) forTyr(`Tyr ${rest}`, rest); });
  test("and nothing more chooses that general", () => { for (const t of ["Tyr", "tyr", " TYR ", "Tyr,", "Tyr:", "Tyr.", "Tyr!", "Tyr?", "Tyr …", "Tyr ,"]) for (const [who] of CHOSEN) expect([t, told(t, who)]).toEqual([t, "chooses Tyr"]); });
  test("that is part of a longer word names nobody", () => { for (const t of ["Tyrs tanks are slow", "Tyrs, hold", "Tyren angriper", "Tyrå holder", "Tyr2 hold", "Tyr-gutten hold", "Tyrannosaurus"]) about(t); });
  test("names nobody when the name stands later", () => { for (const t of ["attack with Tyr", "Heimdall, hold", "and Tyr, hold", "(Tyr) hold"]) about(t); });
  test("is for that one also when it is small, and when two are named for the first", () => { forTyr("tyr hold F7", "hold F7"); forTyr("Tyr, Njord needs you", "Njord needs you"); about("Tyr and Njord, hold"); expect(told("bragi, look at F7", "")).toBe("Bragi: look at F7"); });
  test("the four that went to the wrong one, and the one that went on after its question", () => { for (const rest of ["vil du angripe F7?", "trenger du hjelp?", "fikk du ordren?", "mistet du noen?", "is it safe at F7? Tell me now."]) forTyr(`Tyr ${rest}`, rest); });
  test('and with "all" is for all of them with a comma or a colon after it, whoever is chosen', () => {
    for (const t of ["all: come home", "All, come home", "ALL : come home", " all,come home"]) for (const [who] of CHOSEN) { expect([t, told(t, who)]).toEqual([t, "Njord+Bragi+Tyr: come home"]); expect(c.staff.generals.map((g) => g.orders[0]!.text)).toEqual(Array(3).fill("come home")); }
    for (const [who] of CHOSEN) expect(told("all: Tyr has the lead", who)).toBe("Njord+Bragi+Tyr: Tyr has the lead"); expect(told("all: Tyr, hold", "war")).toBe("Njord+Bragi+Tyr: Tyr, hold");
    for (const t of ["all tanks home", "all in, now", "allow it: go", "all-out attack: F7", "call all: now"]) about(t);
    for (const t of ["all", "all:", "All,"]) for (const [who] of CHOSEN) { const said = c.staff.log.length; expect([t, told(t, who)]).toEqual([t, "chooses all"]); expect(c.staff.log).toHaveLength(said); }
    const d = camp(["war"]); d.staff.tell("war", "all: come home", "I look at C3"); expect(d.g("war").orders[0]).toMatchObject({ words: "come home", text: "come home (I look at C3)" });
  });
  test("and is for one who is not there goes to the one who is chosen", () => { const c = camp(["economy", "scouting"]); c.staff.tell("scouting", "Tyr, hold F7"); expect(c.staff.generals.map((g) => g.orders.map((o) => o.words))).toEqual([[], ["Tyr, hold F7"]]); });
});

test("a question is one with any question mark at its end, and is over with an answer", async () => {
  for (const mark of ["?", "？", "؟", "? "]) { const c = camp(["war"]); c.staff.tell("war", `how many${mark}`); c.models.war.next.push({ say: "Nine." }); await c.on(3); expect([mark, c.g("war").orders]).toEqual([mark, []]); }
  const c = camp(["war"]); c.staff.tell("war", "how many"); c.models.war.next.push({ say: "Nine." }); await c.on(3); expect(c.g("war").orders).toHaveLength(1);
  const d = camp(["war"]); await d.on(3); d.models.war.next.push({ say: "全軍で行く？" }); d.g("war")["from"] = 0; await d.on(30); d.models.war.next.push({ say: "全軍で行く？" }); await d.on(130); expect(d.talk("say")).toEqual(["Tyr: 全軍で行く？"]); // it comes through though it speaks unasked, and once
});
