import { version } from "../server/version.ts" with { type: "macro" };
import { SkirmishAI, levelIncome, type Level } from "./ai/skirmish.ts";
import { Sound, type SoundPrefs } from "./audio/audio.ts";
import { Controls } from "./input/controls.ts";
import type { WheelPrefs } from "./input/wheel.ts";
import { throughServer } from "./llm/conversation.ts";
import { Staff } from "./llm/general.ts";
import { ModelSide } from "./llm/top.ts";
import { mapTag } from "./record/log.ts";
import { pack } from "./record/pack.ts";
import { Recorder } from "./record/recorder.ts";
import { Shelf } from "./record/shelf.ts";
import { Scene3D, TEAM, prepare } from "./render/scene.ts";
import { BARE, LANDS, OPEN, OUTSETS, SIZES, TICK, USUAL, isOutset, isSize, type LandName, type OutsetName, type SizeName } from "./sim/defs.ts";
import { mapOf } from "./sim/lands.ts";
import { Sim } from "./sim/sim.ts";
import { WAYS, doors, type Ways } from "./sim/waves.ts";
import { Shown, clock, waitsFor } from "./ui/clock.ts";
import { Ending } from "./ui/ending.ts";
import { keepEsc, toggleFull } from "./ui/full.ts";
import { Column } from "./ui/column.ts";
import { keepFoot } from "./ui/foot.ts";
import { History } from "./ui/graphs.ts";
import { Matches } from "./ui/matches.ts";
import { load, save } from "./ui/saved.ts";
import { Tree, owned } from "./ui/tree.ts";
import { $, Hud, drawMap, el, gate, mmss } from "./ui/hud.ts";
import { THE_WAVES, verb, whose } from "./ui/names.ts";
import { folderOf, generalsIn, mend, modelsForm, nameOf, playedBy, setupOf, type Side, type Who } from "./ui/sides.ts";
import { PERSON, StaffPanel, generalsForm } from "./ui/staff.ts";
import { bestOf, isMode, keep, left, mendHold, score, waves, type Hold, type Kind } from "./ui/waves.ts";

/** `hold`: for a match against waves, with a side and a start of its own, so that nothing of the other kind changes */
interface Setup { mode: "duel" | "waves"; sides: [Side, Side]; hold: Hold; seed: number; size: SizeName; outset: OutsetName; wait: boolean }

/** The code this page was made from. Bun's development server changes a page piece by piece, and then nobody knows. */
const VERSION = import.meta.hot ? "unknown" : version();

const prefs = load<WheelPrefs & SoundPrefs & { routes: boolean }>("prefs", { routes: false, scroll: "pan", zoomSpeed: 1, volume: 0.7, muted: false });
const sound = new Sound(prefs);
const shown = new Shown(document);
const side = (who: Who): Side => ({ who, level: "normal", model: "claude-opus-5-6", effort: "low", style: "", gap: 5 });
const HOLD: Hold = { side: side("you"), land: "utgard", ways: 1, outset: "economy" };
const setup: Setup = load("setup", { mode: "duel", sides: [side("you"), side("llm")], hold: HOLD, seed: 7, size: USUAL, outset: BARE, wait: false } as Setup);
if (!isSize(setup.size)) setup.size = USUAL; // of another version of the game
if (!isOutset(setup.outset)) setup.outset = BARE;
if (!isMode(setup.mode)) setup.mode = "duel";
setup.hold = mendHold(setup.hold, HOLD);
/** Is it against waves? Then only one side is chosen. */
const holding = (s: Setup = setup) => s.mode === "waves", sidesOf = (s: Setup = setup) => (holding(s) ? [s.hold.side] : s.sides), startOf = (s: Setup = setup) => (holding(s) ? s.hold : s).outset, kindOf = (s: Setup = setup): Kind => ({ seed: s.seed, size: s.size, land: s.hold.land, outset: startOf(s), ways: s.hold.ways });
let llm: { provider: string | null; models: string[]; efforts: string[] } = { provider: null, models: [], efforts: [] };
let served = true; // false on a static host such as GitHub Pages, where nothing can run an LLM
let match: Match | null = null;
const shelf = new Shelf(() => { for (const id of ["end-save", "menu-save"]) $(id).hidden = !shelf.offer; });

/** The models that can play now. */
const models = () => (llm.provider ? llm.models : []);

// ---------------------------------------------------------------- start screen

function sidesForm(): void {
  const hold = holding();
  $("lede").textContent = hold ? "Hold your base against wave after wave, and see how many you can take." : "Hold the metal, build the army, destroy the enemy commander.";
  $("mode").replaceChildren(...([["duel", "Against an opponent"], ["waves", "Hold the line"]] as const).map(([mode, textContent]) => { const b = el("button", { type: "button", textContent, className: setup.mode === mode ? "on" : "", onclick: () => { setup.mode = mode; changed(); preview(); $("mode").querySelector<HTMLElement>(".on")!.focus(); } }); b.setAttribute("aria-pressed", String(setup.mode === mode)); return b; }));
  $<HTMLSelectElement>("outset").value = startOf();
  document.querySelectorAll<HTMLElement>(".side").forEach((box, i) => {
    const s = sidesOf()[i], other = sidesOf()[1 - i];
    const pick = (label: string, value: string, opts: [string, string][], set: (v: string) => void) => {
      const sel = el("select", {}, ...opts.map(([v, t]) => el("option", { value: v, textContent: t }))) as HTMLSelectElement;
      sel.value = value;
      sel.onchange = () => { set(sel.value); changed(); };
      return el("label", {}, label, sel);
    };
    if (!s) { // the waves, which nobody plays
      const best = bestOf(kindOf());
      return box.replaceChildren(el("h2", { textContent: THE_WAVES }), pick("Your base lies", setup.hold.land, Object.entries(LANDS).map(([k, l]) => [k, `${l.called}: ${l.lies}`]), (v) => { setup.hold.land = v as LandName; preview(); }), pick("They come from", String(setup.hold.ways), WAYS.map((n) => [String(n), ["One direction", "Two directions", "Three directions"][n - 1]!]), (v) => { setup.hold.ways = Number(v) as Ways; preview(); }),
        el("p", { textContent: "The first comes after three minutes, and then one every minute, each worth more than the last. Waves 5, 15 and 25 bring aircraft too, and from wave 10 on the others bring giants. There is no enemy base. It is over when your commander falls." }),
        el("p", { className: "best", textContent: best === undefined ? "" : `Your best with these choices: ${waves(best)}` }));
    }
    const kids: Node[] = [
      el("h2", { textContent: i ? "Ember" : "Fjord" }),
      pick("Played by", s.who, [["you", "You"], ["llm", "An LLM"], ["script", "Script AI"]], (v) => { s.who = v as Who; if (v === "you" && other?.who === "you") other.who = llm.provider ? "llm" : "script"; }),
    ];
    if (s.who === "script") kids.push(pick("Strength", s.level, [["easy", "Easy: slow, 75% income"], ["normal", "Normal: fair"], ["hard", "Hard: 135% income"]], (v) => (s.level = v as Level)));
    if (s.who === "llm") kids.push(...modelsForm(s, llm.models, pick, () => save("setup", setup), !!llm.provider));
    const { mex, solar, factory } = OUTSETS[startOf()];
    if (s.who === "you") kids.push(el("p", { textContent: factory ? `You start with a commander, ${mex} extractors, ${solar} solar arrays and a level 2 land factory. Make builders in it, then take more metal spots.` : mex ? `You start with a commander, ${mex} extractors and ${solar} solar arrays. Build a land factory, then take more metal spots.` : "You start with a commander. Build extractors on the metal spots, solar arrays, then a land factory." }), ...generalsForm(s.generals, models(), pick, (role, model) => { s.generals = { ...s.generals, [role]: model }; }));
    box.replaceChildren(...kids);
  });
  const uses = sidesOf().some((s) => s.who === "llm");
  $("llm-note").replaceChildren(...(uses ? (llm.provider ? [el("label", {}, (() => { const c = el("input", { type: "checkbox", checked: setup.wait }) as HTMLInputElement; c.onchange = () => { setup.wait = c.checked; save("setup", setup); }; return c; })(), " Stop the clock while an LLM thinks"), ` (runs on: ${llm.provider})`] : [served ? "No LLM is available. Log in to Claude Code, or set ANTHROPIC_API_KEY, and restart the server." : "An LLM can only play when you run the game on your own machine. See github.com/RuneLind/idavoll."]) : []));
  ($("start") as HTMLButtonElement).disabled = uses && !llm.provider;
}
function changed(): void { save("setup", setup); sidesForm(); }
keepFoot($("menu"), $("foot"));

function preview(): void {
  const cv = $<HTMLCanvasElement>("preview"), c = cv.getContext("2d")!, m = mapOf(setup.seed, setup.size, holding() ? setup.hold.land : OPEN, setup.hold.ways), k = 512 / m.size.world;
  drawMap(c, m, 512);
  c.fillStyle = "#e7d08c"; c.strokeStyle = "#0c1115"; c.lineWidth = 2;
  for (const s of m.spots) { c.beginPath(); c.arc(s.x * k, s.z * k, 4.5, 0, 7); c.fill(); c.stroke(); }
  if (holding()) for (const d of doors(m, setup.hold.ways)) gate(c, d.x * k, d.z * k, 13);
  m.starts.slice(0, holding() ? 1 : 2).forEach((s, i) => { c.fillStyle = TEAM[i]!; c.beginPath(); for (let a = 0; a < 6; a++) c.lineTo(s.x * k + Math.sin(a * 1.047) * 13, s.z * k + Math.cos(a * 1.047) * 13); c.closePath(); c.fill(); c.stroke(); });
}

function showMenu(): void {
  if (match) { match.stop(); shelf.ended(); }
  match = null;
  $("menu").hidden = false;
  $("hud").hidden = true;
  sidesForm();
  preview();
}

/** Recorded matches, to read. Only from the menu, where no match goes on. */
const matches = new Matches($("matches"), () => served, () => shelf.offer?.rec, () => { $("menu").hidden = false; $("open-matches").focus(); });

// ----------------------------------------------------------------------- match

const SPEEDS = [0.5, 1, 2, 4];

class Match {
  readonly sim: Sim;
  readonly scene: Scene3D;
  readonly ctl: Controls;
  readonly hud: Hud;
  /** the sides that models lead */
  readonly models: ModelSide[] = [];
  readonly history: History;
  readonly rec: Recorder;
  private scripts: SkirmishAI[] = [];
  private staff: Staff | null = null;
  private panel: StaffPanel | null = null;
  paused = false;
  speed = 1;
  private acc = 0;
  private last = performance.now();
  /** seconds the last frame took, before the graphics card got it */
  private busy = 0;
  private raf = 0;
  private ending: Ending;
  private column = new Column();

  constructor(readonly s: Setup) {
    // a WebGL context cannot be handed to a new renderer, so every match gets a fresh canvas
    const old = $("world"), canvas = old.cloneNode() as HTMLCanvasElement;
    old.replaceWith(canvas);
    const sides = sidesOf(s), hold = holding(s), names = [...sides.map((p) => nameOf(p, models())), ...(hold ? [THE_WAVES] : [])], me = sides.findIndex((p) => p.who === "you"), generals = me < 0 ? [] : generalsIn(sides[me]!, models());
    this.sim = new Sim(s.seed, names.map((name, i) => ({ name, incomeMul: sides[i]?.who === "script" ? levelIncome(sides[i].level) : 1 })), s.size, startOf(s), hold ? s.hold.ways : undefined, s.hold.land);
    this.history = new History(this.sim);
    this.rec = new Recorder(this.sim, {
      version: VERSION, seed: s.seed, wait: s.wait,
      players: this.sim.players.map(({ name, incomeMul }, i) => ({ name, incomeMul, ...(sides[i] ? playedBy(sides[i], models()) : { who: "waves" }) })),
    });
    shelf.begin(this.rec, { seed: s.seed, size: this.sim.map.size.name, land: this.sim.map.land, players: [...sides.map((p) => folderOf(p, models())), ...(hold ? ["waves"] : [])] }, served);
    sides.forEach((p, i) => {
      if (p.who === "script") this.scripts.push(new SkirmishAI(this.sim, i, p.level));
      if (p.who === "llm") this.models.push(new ModelSide(this.sim, i, setupOf(p, models(), s.wait), this.rec));
    });
    this.scene = new Scene3D(canvas, this.sim);
    this.ctl = new Controls(this.sim, this.scene, canvas, me, prefs, {
      speed: (d) => this.setSpeed(d), pause: () => this.togglePause(), help: () => openHelp(), tree: () => toggleTree(), full: toggleFull, changed: () => {}, keep: () => save("prefs", prefs), sound: (id) => sound.play(id),
    });
    this.ending = new Ending(this.ctl, () => this.finish());
    this.hud = new Hud(this.sim, this.scene, this.ctl, this.models, names, this.history);
    this.hud.resize();
    if (generals.length) {
      const staff = (this.staff = new Staff(this.sim, me, generals, PERSON, this.rec, throughServer));
      this.panel = new StaffPanel(this.sim, this.scene, this.ctl, staff);
      this.hud.whose = (u) => staff.whose(u);
    }
    const at = this.sim.map.starts[Math.max(0, me)]!;
    if (me >= 0) { this.scene.cam.jump(at.x, at.z, this.sim.map.size.opening); this.scene.cam.flyTo(at.x, at.z, 360); this.ctl.select([this.sim.commander(me)!.id]); }
    canvas.focus();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  setSpeed(step: number): void { this.speed = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.indexOf(this.speed) + step))]!; }
  togglePause(): void { this.paused = !this.paused; }

  private frame(now: number): void {
    const t0 = performance.now();
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const all = Math.max(0, (now - this.last) / 1000), dt = Math.min(0.1, all);
    this.last = now;
    const waiting = this.s.wait && waitsFor(this.models) && !this.sim.over;
    const { run, paused } = clock({ paused: this.paused, help: ["controls", "tree"].some((id) => $<HTMLDialogElement>(id).open), waiting }), speed = this.panel?.slow ? this.speed / 5 : this.speed;
    if (run) {
      this.acc += dt * speed;
      let n = 0;
      while (this.acc >= TICK && n++ < 10) { this.step(); this.acc -= TICK; }
      if (this.acc >= TICK) this.acc = 0; // too slow to keep up: let the match lag, not the page
    } else this.staff?.inPause();
    this.ctl.update(dt);
    const { cam } = this.scene;
    sound.frame(this.sim, this.ctl.overlay.viewer, this.ctl.eyes, { x: cam.x, z: cam.z, dist: cam.dist, wide: (cam.unitsPerPixel * cam.w) / 2, turn: cam.turn }, run && !this.sim.over);
    this.scene.render(Math.min(1, this.acc / TICK), dt, this.ctl.overlay, { all, page: this.busy, seen: shown.ask() });
    this.rec.look({ selected: this.ctl.overlay.selected, cam, viewer: this.ctl.overlay.viewer, paused, speed });
    this.panel?.update();
    this.hud.update(dt, { paused: this.paused, speed, waiting });
    if (!this.panel?.held && !this.hud.held) this.column.arrange();
    if (this.sim.over) this.ending.look();
    this.busy = (performance.now() - t0) / 1000;
  }

  private step(): void {
    this.staff?.tick();
    for (const m of this.models) m.tick();
    for (const a of this.scripts) a.tick();
    this.sim.step();
    this.rec.note();
    this.history.note();
  }

  /** The match is counted, and what its last screen says is there. */
  private finish(): void {
    const { sim } = this, w = sim.over!.winner, me = this.ctl.side;
    if (sim.waves) return this.scored();
    $("end-title").textContent = me < 0 ? `${sim.players[w]?.name ?? "Nobody"} ${verb(sim.players[w]?.name ?? "", "wins", "win")}` : w === me ? "Victory" : "Defeat";
    $("end-text").textContent = `${whose(sim.players[1 - w]?.name ?? "Nobody")} commander fell after ${mmss(sim.time)}.`;
    const row = (t: string, f: (p: Sim["players"][number]) => number) => el("tr", {}, el("td", { textContent: t }), ...sim.players.map((p) => el("td", { textContent: Math.round(f(p)).toLocaleString("en") })));
    $("end-stats").replaceChildren(el("tr", {}, el("th"), ...sim.players.map((p) => el("th", { textContent: p.name }))), row("Units and structures built", (p) => p.stats.built), row("Lost", (p) => p.stats.lost), row("Destroyed", (p) => p.stats.killed), row("Metal gathered", (p) => p.stats.metalMade), row("Enemy metal destroyed", (p) => p.stats.metalKilled));
    this.counted(me < 0 || w === me);
  }
  /** The same for a match against waves: how many were held, and what the side that held them did. */
  private scored(): void {
    const { sim } = this, mine = this.ctl.side >= 0, [p] = sim.players, { title, text, best } = score(sim, p!.name, mine, mine ? keep(kindOf(this.s), sim.waves!.held) : undefined);
    $("end-title").textContent = title;
    $("end-text").textContent = text;
    $("end-stats").replaceChildren(...([["Units and structures built", p!.stats.built], ["Lost", p!.stats.lost], ["Enemies destroyed", p!.stats.killed], ["Metal gathered", p!.stats.metalMade], ["Enemy metal destroyed", p!.stats.metalKilled]] as const).map(([t, v]) => el("tr", {}, el("td", { textContent: t }), el("td", { textContent: Math.round(v).toLocaleString("en") }))));
    this.counted(!mine || best);
  }
  private counted(won: boolean): void { this.rec.end("over"); shelf.ended(); sound.play(won ? "won" : "lost"); }

  resize(): void { this.scene.resize(); this.hud.resize(); }
  stop(): void { if (this.ctl.side >= 0) left(kindOf(this.s), this.sim); this.ending.close(); this.rec.close(); cancelAnimationFrame(this.raf); sound.reset(); this.ctl.dispose(); for (const m of this.models) m.close(); this.staff?.close(); this.panel?.close(); this.scene.dispose(); }
}

function start(): void {
  sound.unlock();
  $("menu").hidden = true;
  $("hud").hidden = false;
  match?.stop();
  match = new Match(structuredClone(setup));
  (window as unknown as { idavoll: Match }).idavoll = match; // for the console and the browser test
}
/** Hands over the last recording as a file. */
async function saveRecording(): Promise<void> {
  const kept = shelf.offer;
  if (!kept) return;
  const a = el("a", { href: URL.createObjectURL(new Blob([await pack(kept.rec)])), download: `idavoll-${mapTag(kept.who.seed, kept.who.size, kept.who.land)}-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.idavoll` }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
function openHelp(): void { $<HTMLSelectElement>("pref-scroll").value = prefs.scroll; $<HTMLInputElement>("pref-zoom").value = String(prefs.zoomSpeed); $<HTMLInputElement>("pref-volume").value = String(prefs.volume); $<HTMLInputElement>("pref-mute").checked = prefs.muted; $<HTMLInputElement>("pref-routes").checked = prefs.routes; $<HTMLDialogElement>("controls").showModal(); }

const tree = new Tree($<HTMLDialogElement>("tree"));
/** Opens the tech tree, or closes it. In a match it is about the side whose eyes one sees through. With both sides on show it is about one's own, or about nobody when one only watches. It begins with the type that is selected, but not with one of another side than it is about: what is remembered of a building may have become something else. */
function toggleTree(): void {
  const side = match?.ctl.eyes ?? -1, types = new Set(match?.ctl.selection.filter((u) => side < 0 || u.owner === side).map((u) => u.def.id));
  tree.toggle(TEAM[Math.max(0, side)]!, side < 0 ? null : { name: match!.sim.players[side]!.name, have: owned(match!.sim, side) }, types.size === 1 ? [...types][0] : undefined);
}

$("start").onclick = start;
$("open-tree").onclick = toggleTree;
$("show-tree").onclick = () => match?.ctl.tree();
$("open-matches").onclick = () => { $("menu").hidden = true; matches.show(); };
$("reroll").onclick = () => { setup.seed = 1 + Math.floor(Math.random() * 99999); $<HTMLInputElement>("seed").value = String(setup.seed); changed(); preview(); };
$<HTMLInputElement>("seed").value = String(setup.seed);
$("seed").onchange = () => { setup.seed = Math.min(99999, Math.max(1, Math.round(Number($<HTMLInputElement>("seed").value) || 7))); $<HTMLInputElement>("seed").value = String(setup.seed); changed(); preview(); };
const sizes = $<HTMLSelectElement>("size");
sizes.replaceChildren(...Object.values(SIZES).map((s) => el("option", { value: s.name, textContent: s.called })));
sizes.value = setup.size;
sizes.onchange = () => { setup.size = sizes.value as SizeName; changed(); preview(); };
const outsets = $<HTMLSelectElement>("outset");
outsets.replaceChildren(...Object.entries(OUTSETS).map(([value, o]) => el("option", { value, textContent: o.called })));
outsets.onchange = () => { (holding() ? setup.hold : setup).outset = outsets.value as OutsetName; changed(); };
$("pause").onclick = () => match?.togglePause();
$("slower").onclick = () => match?.setSpeed(-1);
$("faster").onclick = () => match?.setSpeed(1);
$("help").onclick = () => match?.ctl.help();
$("quit").onclick = showMenu;
$("end-look").onclick = () => $<HTMLDialogElement>("end").close();
$("end-save").onclick = $("menu-save").onclick = () => void saveRecording();
$("end-menu").onclick = () => { $<HTMLDialogElement>("end").close(); showMenu(); };
$<HTMLSelectElement>("pref-scroll").onchange = (e) => { prefs.scroll = (e.target as HTMLSelectElement).value as WheelPrefs["scroll"]; save("prefs", prefs); };
$<HTMLInputElement>("pref-zoom").oninput = (e) => { prefs.zoomSpeed = Number((e.target as HTMLInputElement).value); save("prefs", prefs); };
$<HTMLInputElement>("pref-routes").onchange = (e) => { prefs.routes = (e.target as HTMLInputElement).checked; save("prefs", prefs); };
const soundPref = () => { save("prefs", prefs); sound.unlock(); sound.apply(); sound.play("order"); };
$<HTMLInputElement>("pref-volume").oninput = (e) => { prefs.volume = Number((e.target as HTMLInputElement).value); soundPref(); };
$<HTMLInputElement>("pref-mute").onchange = (e) => { prefs.muted = (e.target as HTMLInputElement).checked; soundPref(); };
for (const t of ["pointerdown", "pointerup"]) addEventListener(t, () => match && sound.unlock()); // with a finger only the second counts as a click. some browsers put sound to sleep by themselves
// a focused button or checkbox would swallow Space and letters meant for the match
$("hud").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("button, input[type=checkbox]") && $("hud").contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); }); // not what has the focus in a dialog that it opened
addEventListener("resize", () => match?.resize());
document.addEventListener("keydown", keepEsc);
// in a match the controls listen for this key
document.addEventListener("keydown", (e) => { if (!match && e.key.toLowerCase() === "f" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as HTMLElement).closest?.("input:not([type=checkbox]), textarea, select")) void toggleFull(); });
addEventListener("pagehide", () => { match?.stop(); shelf.leave(); });

try { llm = await (await fetch("/api/llm")).json(); } catch { served = false; /* opened without the server: script AI still works */ }
void sound.prepare();
prepare();
for (const s of [...setup.sides, setup.hold.side]) { mend(s, llm.models); if (s.who === "llm" && !llm.provider) s.who = "script"; }
showMenu();
