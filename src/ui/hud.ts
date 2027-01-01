import { DEF_IDS, DEFS, isCommander, isEngineer, type DefId } from "../sim/defs.ts";
import { heightAt, type GameMap } from "../sim/map.ts";
import { shortOf } from "../sim/short.ts";
import type { Order, Sim, Unit } from "../sim/sim.ts";
import { SENT } from "../sim/waves.ts";
import { builderMenu, factories, factoryMenu, foreman, makers, walkerMenu, type Choice, type Controls, type Mode } from "../input/controls.ts";
import { HOLD, isFinger } from "../input/touch.ts";
import { LETTERS, sectorOf, sectorSide } from "../llm/places.ts";
import type { ModelSide } from "../llm/top.ts";
import { iconUrl } from "../render/icons.ts";
import { ORDER_COLOR, TEAM, type Scene3D } from "../render/scene.ts";
import { badges, type Stop } from "../render/routes.ts";
import { ALL, lookers, secret } from "../render/sight.ts";
import { Card } from "./card.ts";
import { Graphs, type History } from "./graphs.ts";
import { verb } from "./names.ts";
import { showAhead } from "./waves.ts";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const el = (tag: string, props: Record<string, unknown> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in e) (e as unknown as Record<string, unknown>)[k] = v; else e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
};
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const num = (n: number) => (n >= 99950 ? `${Math.round(n / 1000)}k` : n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

/** Flat picture of the terrain for the minimap and the start screen. */
export function drawMap(c: CanvasRenderingContext2D, map: GameMap, size: number): void {
  const img = c.createImageData(size, size), k = map.size.world / size;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const wx = x * k, wz = y * k, h = heightAt(map, wx, wz), s = (heightAt(map, wx - k, wz - k) - heightAt(map, wx + k, wz + k)) * 2.6;
    const t = Math.min(1, Math.max(0, h / 85)), wet = h < 0;
    img.data[i] = (wet ? 16 : 62 + t * 95) - s; img.data[i + 1] = (wet ? 38 : 72 + t * 78) - s; img.data[i + 2] = (wet ? 48 : 48 + t * 84) - s; img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
}

/** The sign of a place that waves come from, on the minimap and the start screen. */
export function gate(c: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  c.fillStyle = TEAM[SENT]!; c.strokeStyle = "#0c1115"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x, y + r); c.lineTo(x - r, y - r); c.lineTo(x + r, y - r); c.closePath(); c.fill(); c.stroke();
}

const CMDS: { mode: Mode | "stop"; key: string; label: string; ok: (us: Unit[]) => boolean; touch?: boolean }[] = [
  { mode: "move", key: "M", label: "Move", ok: () => true, touch: true }, // a tap on a unit selects it, so this is the way to go right there
  { mode: "attackMove", key: "A", label: "Attack", ok: (us) => us.some((u) => u.def.weapon) },
  { mode: "patrol", key: "P", label: "Patrol", ok: () => true },
  { mode: "guard", key: "G", label: "Guard", ok: () => true },
  { mode: "stop", key: "S", label: "Stop", ok: () => true },
  { mode: "repair", key: "R", label: "Repair", ok: (us) => us.some((u) => u.def.build) },
  { mode: "reclaim", key: "E", label: "Reclaim", ok: (us) => us.some((u) => u.def.build) },
  { mode: "hold", key: "H", label: "Hold area", ok: (us) => us.some((u) => u.def.holds) },
  { mode: "overcharge", key: "D", label: "Overcharge", ok: (us) => us.some((u) => isCommander(u.def)) },
];
const HINTS: Record<Mode, string> = {
  attackMove: "Click where to attack", patrol: "Click patrol points, Shift for several", guard: "Click a friendly unit to guard", repair: "Click a friendly unit, site or factory",
  reclaim: "Click a wreck to turn it into metal", overcharge: "Click an enemy near the commander (500 energy)", move: "Click where to go",
  hold: "Click the middle of an area to keep extractors in, Shift for several",
};

/** The same for a finger, which clicks and has Shift in its own way. */
const byFinger = (hint: string) => hint.replace("Click", "Tap").replace("Drag", "Hold and drag").replace("Shift", "Queue").replace("Press V", "Tap your own side, above the minimap,");

const ORDER_NAME: Record<Stop["t"], string> = { move: "Move", attackMove: "Attack towards", patrol: "Patrol", attack: "Attack", overcharge: "Overcharge", guard: "Guard", repair: "Repair", reclaim: "Reclaim", build: "Build", hold: "Hold area" };

/** An order in words, with no more about its target than the side of the unit knows. */
export function orderText(sim: Sim, u: Unit, o: Order): string {
  if (!("target" in o)) { const to = "fx" in o ? { x: o.fx ?? o.x, z: o.fz ?? o.z } : o, at = sectorOf(to.x, to.z, sim.map.size); return o.t === "build" ? `Build ${DEFS[o.def].name} in ${at}` : `${{ move: "Move to", attackMove: "Attack towards", patrol: "Patrol to", hold: "Hold an area in" }[o.t]} ${at}`; }
  if (o.t === "reclaim") { const w = sim.wrecks.get(o.target); return w && !secret(sim, u.owner, w) ? `Reclaim the wreck of ${w.def.name}` : "Reclaim"; }
  const v = sim.get(o.target), name = v && sim.sees(u.owner, v) ? v.def.name : sim.players[u.owner]!.ghosts.get(o.target)?.def.name ?? "";
  if (o.t === "attack" && !name && v && sim.detects(u.owner, v)) return `${ORDER_NAME.attackMove} ${sectorOf(v.x, v.z, sim.map.size)}`; // a dot on the radar. The match gives this order to those that cannot hit what it is, so with other words for the rest one would learn it
  return `${o.t === "repair" ? "Repair or assist" : ORDER_NAME[o.t]} ${name}`.trim();
}

const orderIcons = new Map<string, HTMLCanvasElement | HTMLImageElement>();
/** Small picture of an order: the building's own symbol, or a sign for the rest. */
function orderIcon(s: Stop, color: string): CanvasImageSource {
  const key = (s.def ?? s.t) + color;
  let i = orderIcons.get(key);
  if (i) return i;
  if (s.def) { const img = new Image(); img.src = iconUrl(s.def, color); i = img; }
  else {
    const cv = (i = document.createElement("canvas")), c = cv.getContext("2d")!;
    cv.width = cv.height = 36;
    c.strokeStyle = c.fillStyle = color; c.lineWidth = 4; c.lineCap = c.lineJoin = "round";
    const path = (...p: number[]) => { c.beginPath(); c.moveTo(p[0]!, p[1]!); for (let k = 2; k < p.length; k += 2) c.lineTo(p[k]!, p[k + 1]!); c.stroke(); };
    if (s.t === "move") { path(7, 18, 28, 18); path(20, 9, 29, 18, 20, 27); }
    else if (s.t === "patrol") { c.beginPath(); c.arc(18, 18, 10, 0.5, 5.4); c.stroke(); path(18, 9, 25, 11, 27, 4); }
    else if (s.t === "guard") { path(18, 6, 28, 10, 27, 21, 18, 30, 9, 21, 8, 10, 18, 6); }
    else if (s.t === "repair") { path(18, 8, 18, 28); path(8, 18, 28, 18); }
    else if (s.t === "reclaim") { path(18, 6, 18, 21); path(10, 14, 18, 22, 26, 14); path(8, 29, 28, 29); }
    else if (s.t === "hold") { c.beginPath(); c.arc(18, 18, 13, 0, 7); c.stroke(); path(18, 12, 18, 24); path(12, 18, 24, 18); }
    else { c.beginPath(); c.arc(18, 18, 9, 0, 7); c.stroke(); for (const [a, b, d, e] of [[18, 3, 18, 12], [18, 24, 18, 33], [3, 18, 12, 18], [24, 18, 33, 18]] as const) path(a, b, d, e); }
  }
  orderIcons.set(key, i);
  return i;
}

export class Hud {
  private mini = $<HTMLCanvasElement>("mini").getContext("2d")!;
  private miniBg = document.createElement("canvas");
  /** one dot for each cell */
  private fogCtx: CanvasRenderingContext2D;
  private over = $<HTMLCanvasElement>("over");
  private o2 = this.over.getContext("2d")!;
  private sig = "";
  private filled = new Map<string, string>();
  private newsAt = 0;
  private slowT = 0;
  private cards: Card[];
  private lastToast = new Map<string, number>();
  /** the buttons that choose whose eyes one looks through, and the choice they show */
  private looks: { v: number; b: HTMLElement }[];
  private fog: HTMLInputElement;
  private routes: HTMLInputElement;
  private chart: HTMLInputElement;
  private opts: HTMLElement;
  /** how one changes the angle of the view, and the way back from it */
  private angle: { tip: HTMLElement; back: HTMLElement };
  private graphs: Graphs;
  /** the buttons for a finger, which has no keys */
  private bar: { box: HTMLElement; queue: HTMLElement; off: HTMLElement };
  /** what is on show. NaN: nothing yet */
  private viewer = NaN;
  /** the side whose news is on show, or -1 */
  private told = -2;
  /** the general who leads a unit, "you" when it was taken from one, or "" */
  whose: (u: Unit) => string = () => "";

  constructor(private sim: Sim, private scene: Scene3D, private ctl: Controls, sides: ModelSide[], private names: string[], history: History) {
    const { world, cols } = sim.map.size;
    this.fogCtx = Object.assign(document.createElement("canvas"), { width: cols, height: cols }).getContext("2d")!;
    this.miniBg.width = this.miniBg.height = 400;
    drawMap(this.miniBg.getContext("2d")!, sim.map, 400);
    this.looks = [-1, ...sim.players.keys()].map((v) => {
      const own = v === ctl.side, b = el("button", { textContent: v < 0 ? "Both sides" : names[v]!, title: v < 0 ? "All that both sides have (V)" : own ? "Back to your own side (V)" : `What ${names[v]} ${verb(names[v]!, "sees and has", "see and have")} on order (V)${ctl.side >= 0 ? ". Spoils the surprise" : ""}`, onclick: () => ctl.look(v) });
      if (v >= 0) b.style.setProperty("--c", TEAM[v]!);
      return { v, b };
    });
    const box = (set: (on: boolean) => void) => { const b = el("input", { type: "checkbox" }) as HTMLInputElement; b.onchange = () => set(b.checked); return b; };
    this.fog = box((on) => ctl.setFog(on)); this.routes = box((on) => ctl.setRoutes(on)); this.chart = box((on) => { ctl.graphs = on; });
    this.angle = { tip: el("span", { className: "angle for-keys", textContent: `Hold ${/Mac|iP/.test(navigator.platform) ? "⌘" : "Ctrl"} to change the angle`, title: "And move the pointer: to the side goes round, up goes down to the ground" }), back: el("button", { className: "angle for-keys", textContent: "Back to the usual angle", title: "North up again (N)", onclick: () => scene.cam.straighten() }) };
    this.opts = el("div", { className: "opts" }, el("label", { title: "Dark where neither side sees (O)" }, this.fog, "Fog of war"), el("label", { title: "How each side does (T)" }, this.chart, "Graphs"), this.angle.tip, this.angle.back);
    $("view").replaceChildren(el("span", { textContent: "See the match as" }), ...this.looks.map((l) => l.b), el("label", { className: "plans", title: "What all your units have on order, or those you select (Y)" }, this.routes, "Show all plans"), this.opts);
    this.graphs = new Graphs(history, names);
    this.bar = { box: $("touch"), queue: el("button", { textContent: "Queue", onclick: () => ctl.setQueue(!ctl.queue) }), off: el("button") };
    this.bar.box.replaceChildren(el("button", { textContent: "Idle builder", onclick: () => ctl.nextIdle() }), el("button", { textContent: "Army", onclick: () => ctl.army() }), this.bar.queue, this.bar.off);
    this.cards = sides.map((s) => new Card(sim, scene, ctl, s, names[s.side]!));
    $("hud").classList.toggle("played", ctl.side >= 0);
    $("llms").replaceChildren(...this.cards.map((c) => c.box));
    $("toasts").replaceChildren();
    const m = $("mini");
    const jump = (e: PointerEvent) => { const r = m.getBoundingClientRect(); scene.cam.flyTo(((e.clientX - r.left) / r.width) * world, ((e.clientY - r.top) / r.height) * world, scene.cam.overview ? 700 : undefined); };
    m.onpointerdown = (e) => { m.setPointerCapture(e.pointerId); jump(e); };
    m.onpointermove = (e) => { if (e.buttons & 1 && !document.querySelector("dialog[open]")) jump(e); }; // the pointer that went down on it is still its own when a dialog opens
  }

  /** Is a card being pressed, so that nothing on it may move? */
  get held(): boolean { return this.cards.some((c) => c.held); }
  resize(): void { const r = Math.min(devicePixelRatio || 1, 2); this.over.width = innerWidth * r; this.over.height = innerHeight * r; this.o2.setTransform(r, 0, 0, r, 0, 0); }

  update(dt: number, state: { paused: boolean; speed: number; waiting: boolean }): void {
    this.drawOver();
    if (this.ctl.overlay.viewer !== this.viewer) this.look();
    this.slowT -= dt;
    if (this.slowT > 0) return;
    this.slowT = 0.12;
    const { sim, ctl } = this;
    $("time").textContent = mmss(sim.time);
    $("speed").textContent = state.waiting ? "waiting" : `${state.speed}×`; $("speed").title = state.waiting ? "for the LLM to answer" : ""; // a longer word would push the buttons down
    $("pause").textContent = state.paused ? "Resume" : "Pause";
    $("pause").classList.toggle("on", state.paused);
    showAhead(sim);
    $("top").hidden = ctl.eyes < 0;
    if (ctl.eyes >= 0) this.resources();
    for (const { v, b } of this.looks) b.hidden = !ctl.views.includes(v);
    this.opts.hidden = !ctl.open;
    this.fog.checked = ctl.overlay.viewer !== ALL; this.fog.disabled = ctl.overlay.viewer >= 0; // a side always has its own fog
    this.chart.checked = ctl.graphs; this.routes.checked = ctl.routes || ctl.overlay.plans; this.routes.disabled = ctl.overlay.plans; // those of a side that somebody else plays are always on show
    this.angle.back.hidden = !(this.angle.tip.hidden = this.scene.cam.free > 0);
    $("graphs").hidden = !ctl.open || !ctl.graphs;
    if (ctl.open && ctl.graphs) this.graphs.draw();
    this.drawMini();
    this.panel();
    this.touch();
    this.news();
    for (const c of this.cards) c.update();
  }

  /** Something else is on show. What was told to one side is not for another, but it stays as long as that side's news is on show. */
  private look(): void {
    this.viewer = this.ctl.overlay.viewer;
    if (this.ctl.eyes !== this.told) { this.told = this.ctl.eyes; this.newsAt = this.sim.tick; this.lastToast.clear(); $("toasts").replaceChildren(); }
    for (const { v, b } of this.looks) b.classList.toggle("on", v === Math.max(-1, this.viewer));
    this.slowT = 0;
  }

  private touch(): void {
    const { ctl, bar } = this, begun = !!(ctl.mode || ctl.overlay.place || ctl.buildKeys), says = begun ? "Cancel" : "Deselect";
    bar.box.hidden = ctl.me < 0 || !!this.sim.over;
    bar.queue.classList.toggle("on", !!ctl.queue);
    // a new button when it says something else, so that a slow tap never does the other thing
    if (bar.off.textContent !== says) { const b = el("button", { textContent: says, onclick: () => ctl.escape() }); bar.off.replaceWith(b); bar.off = b; }
  }

  private resources(): void {
    const p = this.sim.players[this.ctl.eyes]!;
    const set = (k: "m" | "e", v: number, cap: number, inc: number, use: number) => {
      $(`${k}-now`).textContent = num(v);
      $(`${k}-bar`).style.width = `${(v / cap) * 100}%`;
      $(`${k}-in`).textContent = `+${inc.toFixed(inc < 100 ? 1 : 0)}`;
      $(`${k}-out`).textContent = `−${use.toFixed(use < 100 ? 1 : 0)}`;
    };
    set("m", p.metal, p.capM, p.incM, p.useM);
    set("e", p.energy, p.capE, p.incE, p.useE);
    const s = $("stall"), out = shortOf(p);
    s.hidden = !out;
    if (out) s.textContent = `Out of ${out}: building at ${Math.round(p.eff * 100)}% speed`;
  }

  private drawMini(): void {
    const { world, cols } = this.sim.map.size, c = this.mini, s = 400 / world, v = this.ctl.overlay.viewer, p = v >= 0 ? this.sim.players[v]! : null, eyes = lookers(this.sim, v);
    c.drawImage(this.miniBg, 0, 0);
    if (eyes.length) {
      const img = this.fogCtx.createImageData(cols, cols);
      for (let i = 0; i < cols * cols; i++) img.data[i * 4 + 3] = eyes.some((e) => e.visible[i]) ? 0 : eyes.some((e) => e.explored[i]) ? 105 : 160;
      this.fogCtx.putImageData(img, 0, 0);
      c.drawImage(this.fogCtx.canvas, 0, 0, 400, 400);
    }
    c.fillStyle = "#e7d08c";
    for (const m of this.sim.map.spots) c.fillRect(m.x * s - 2, m.z * s - 2, 4, 4);
    for (const d of this.sim.waves?.doors ?? []) gate(c, d.x * s, d.z * s, 9);
    const dot = (x: number, z: number, r: number, col: string) => { c.fillStyle = "#000"; c.fillRect(x * s - r - 1, z * s - r - 1, r * 2 + 2, r * 2 + 2); c.fillStyle = col; c.fillRect(x * s - r, z * s - r, r * 2, r * 2); };
    if (p) for (const g of p.ghosts.values()) dot(g.x, g.z, 3, TEAM[g.owner]!);
    for (const u of this.sim.units) if (!u.dead && (v < 0 || this.sim.detects(v, u))) dot(u.x, u.z, isCommander(u.def) ? 6 : u.def.cls === "building" ? 3 : 2.5, TEAM[u.owner]!);
    const { cam } = this.scene, b = cam.bounds(0);
    c.strokeStyle = "#fff"; c.lineWidth = 2;
    if (b.free) { c.beginPath(); for (const p of cam.corners) c.lineTo(p.x * s, p.z * s); c.closePath(); c.stroke(); }
    else c.strokeRect(Math.max(1, b.x0 * s), Math.max(1, b.z0 * s), Math.min(398, b.x1 * s) - Math.max(1, b.x0 * s), Math.min(398, b.z1 * s) - Math.max(1, b.z0 * s));
  }

  /** Selection box and, on the strategic map, sector names along the edges. */
  private drawOver(): void {
    const { cam } = this.scene, c = this.o2, b = this.ctl.box, k = cam.strategic * (1 - cam.free); // the edges are where the sectors are only with north up
    c.clearRect(0, 0, innerWidth, innerHeight);
    if (b) { c.fillStyle = "rgba(125,255,176,.08)"; c.strokeStyle = "rgba(160,255,200,.9)"; c.lineWidth = 1; c.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); c.strokeRect(b.x0 + 0.5, b.y0 + 0.5, b.x1 - b.x0, b.y1 - b.y0); }
    const f = this.ctl.held;
    if (f) { c.strokeStyle = "rgba(160,255,200,.9)"; c.lineWidth = 2; c.beginPath(); c.arc(f.x, f.y, 44, 0, 7); c.stroke(); } // wide enough to be seen around a finger
    if (this.ctl.overlay.showOrders || this.ctl.overlay.routes || this.ctl.overlay.plans) this.stops();
    if (k < 0.3) return;
    c.font = '600 15px "Barlow Condensed", sans-serif'; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillStyle = `rgba(200,214,221,${(k - 0.3) * 1.1})`; c.strokeStyle = `rgba(10,15,18,${(k - 0.3) * 1.2})`; c.lineWidth = 3;
    const v = cam.bounds(0), text = (s: string, x: number, y: number) => { c.strokeText(s, x, y); c.fillText(s, x, y); };
    const top = Math.max(76, cam.project(cam.x, 0, 0).y - 12), left = Math.max(14, cam.project(0, 0, cam.z).x - 14);
    const side = sectorSide(this.sim.map.size);
    for (let i = 0; i < 16; i++) {
      const w = (i + 0.5) * side;
      if (w > v.x0 && w < v.x1) text(LETTERS[i]!, cam.project(w, 0, cam.z).x, top);
      const y = cam.project(cam.x, 0, w).y;
      if (w > v.z0 && w < v.z1 && y > top + 12) text(String(i + 1), left, y);
    }
  }

  /** Numbered badges on the queued orders. Badges that would cover each other become one, such as 2–4. */
  private stops(): void {
    const cam = this.scene.cam, near = cam.dist < 900, { stops } = this.scene.plan;
    const at = (s: Stop) => { const p = cam.project(s.x, this.sim.height(s.x, s.z), s.z); return p.behind || p.x < -40 || p.y < -40 || p.x > innerWidth + 40 || p.y > innerHeight + 40 ? null : p; };
    for (const s of stops) if (s.next && !s.ok) { const p = at(s); if (p) this.badge(p.x, p.y - 26, "No way there", null, "#ff6a5e"); }
    for (const b of badges(stops, at).reverse()) {
      const { from: s, to } = b, n = !to.n ? "" : s.n === to.n ? String(s.n) : `${s.n}–${to.n}`;
      const what = b.ok ? (s.def ? DEFS[s.def].name : s.n ? ORDER_NAME[s.t] : "Rally point") : "No way there", color = b.ok ? `#${ORDER_COLOR[s.t].toString(16).padStart(6, "0")}` : "#ff6a5e";
      this.badge(b.x, b.y, near && b.same ? `${n}  ${what}`.trim() : n, b.same ? s : null, color);
    }
  }

  private badge(x: number, y: number, text: string, s: Stop | null, color: string): void {
    const c = this.o2, h = 22, icon = s ? 20 : 0;
    c.font = '600 15px "Barlow Condensed", sans-serif'; c.textAlign = "left"; c.textBaseline = "middle";
    const w = c.measureText(text).width + (text ? 16 : 8) + icon;
    x = Math.round(x - w / 2); y = Math.round(y - h / 2);
    c.beginPath(); c.roundRect(x, y, w, h, h / 2);
    c.fillStyle = "rgba(9,14,17,.88)"; c.fill();
    c.strokeStyle = color; c.lineWidth = 2; c.stroke();
    if (s) c.drawImage(orderIcon(s, color), x + 5, y + 2, 18, 18);
    c.fillStyle = "#eef4f6"; c.fillText(text, x + 8 + icon, y + h / 2 + 1);
  }

  private panel(): void {
    const { ctl, sim } = this, sel = ctl.selection, hint = $("hint"), p = ctl.overlay.place, away = ctl.side >= 0 && ctl.me < 0 && !sim.over;
    hint.hidden = !(ctl.mode || p || ctl.buildKeys || away || ctl.queue);
    const works = !!sel.length && sel.every((s) => s.owner !== ctl.me || s.def.cls === "building");
    const tip = away ? `You see what ${this.names[this.viewer]} ${verb(this.names[this.viewer] ?? "", "sees", "see")}. Press V to go back and give orders` : ctl.mode ? (ctl.mode === "patrol" && works ? "Click where new units patrol, Shift for several points" : HINTS[ctl.mode]) : p ? `Place ${DEFS[p.def].name}. ${p.def === "mex" ? "It snaps to metal spots." : "Drag for a row."} Shift places more` : ctl.buildKeys ? "Press the letter of a structure" : "Orders are queued, and a unit you tap is added";
    if (!hint.hidden) hint.textContent = ctl.finger ? byFinger(tip) : tip;
    $("panel").hidden = !sel.length;
    if (!sel.length) { this.sig = ""; return; }
    const one = sel.length === 1 ? sel[0]! : null, mine = sel[0]!.owner === ctl.me && !sim.over, u = one;
    // of what lies out of sight the player knows no more than he remembers
    const sees = (s: Unit) => this.viewer < 0 || sim.sees(this.viewer, s), type = (s: Unit) => (!sees(s) && sim.players[this.viewer]!.ghosts.get(s.id)?.def) || s.def, seen = !u || sees(u);
    const kinds = new Map<DefId, number>();
    for (const id of DEF_IDS) { const n = sel.filter((s) => type(s).id === id).length; if (n) kinds.set(id, n); } // in a fixed order, so that they do not change places when a unit dies
    const own = sim.over ? [] : sel.filter((s) => s.owner === ctl.me), builder = foreman(own, ctl.me), menu = builder ? null : factoryMenu(own, ctl.me);
    const fac = menu?.maker, options: Choice[] = menu?.choices ?? (builder ? [...builderMenu(builder.def), ...walkerMenu(own, ctl.me)] : []), pl = own.length ? sim.players[ctl.me]! : null, takers = makers(own, ctl.me);
    const queued = (id: DefId) => !!fac || !!DEFS[id].from; // it goes through a queue. All else is placed on the map
    const q = (id: DefId) => takers.reduce((n, f) => n + f.queue.reduce((m, e) => m + (e.def === id ? e.n : 0), 0) + (f.making?.def === id ? 1 : 0), 0);
    const next = u && !mine && (this.viewer < 0 || u.owner === this.viewer) ? DEF_IDS.map((id) => [u.queue.reduce((n, e) => n + (e.def === id ? e.n : 0), 0), DEFS[id].name] as const).filter(([n]) => n).map(([n, name]) => `${n} ${name}`).join(", ") : "";
    const live = !seen ? "unseen" : u ? `${Math.ceil(u.hp)}/${u.def.hp}/${Math.round(u.progress * 100)}/${u.orders[0]?.t ?? ""}${u.orders.length}/${u.making ? Math.round(u.making.progress * 100) : ""}/${u.def.mends && u.job?.kind}` : "";
    const lead = u && !sim.over ? this.whose(u) : "";
    // what an enemy has on order is not for one who plays against it
    const tells = !!u && !sim.over && (this.viewer < 0 || u.owner === this.viewer), list = tells ? u.orders.map((o) => orderText(sim, u, o)) : [];
    const sig = [[...kinds].join(), tells, ctl.eyes, lead, live, next, list.join(), ctl.mode, p?.def, ctl.buildKeys, (builder ?? fac)?.id, fac?.repeat, options.map(({ def: d }) => `${queued(d) ? q(d) : ""}${pl && pl.metal < DEFS[d].metal * 0.25 ? "p" : ""}`).join()].join("|");
    if (sig === this.sig) return;
    this.sig = sig;

    const color = TEAM[sel[0]!.owner]!;
    if (u) {
      const d = type(u), making = !u.making ? "" : `${DEFS[u.making.def].from ? "Becoming a" : "Building"} ${DEFS[u.making.def].name}, ${Math.round(u.making.progress * 100)}%${next && `, then ${next}`}`;
      const order = d.cls === "building" ? [!making && (tells || u.owner === ctl.eyes) && d.build && "Idle", tells && u.orders.length && "New units go on patrol"].filter(Boolean).join(". ") : u.orders.length ? { move: "Moving", attackMove: "Attacking", patrol: "On patrol", attack: "Attacking", guard: "Guarding", repair: "Repairing or assisting", overcharge: "Overcharging", reclaim: "Reclaiming", build: "Building", hold: "Holding an area" }[u.orders[0]!.t] + (u.orders.length > 1 && !tells ? `, ${u.orders.length - 1} more queued` : "") : !making && (tells || u.owner === ctl.eyes) && u.def.build ? (u.def.mends && u.job?.kind === "repair" ? "Mending" : "Idle") : "";
      const now = !seen ? "" : u.progress < 1 ? `Under construction, ${Math.round(u.progress * 100)}%${next && `, then ${next}`}` : [making, order].filter(Boolean).join(". "); // the Jarl goes on with its orders while it is upgraded
      const [, , hp, does, orders] = this.fill("info", `one ${d.id} ${u.id}`, () => [el("h3", { textContent: d.name }), el("p", { textContent: d.role }), el("p"), el("p"), el("ol")]);
      hp!.textContent = seen ? `${Math.ceil(u.hp)} of ${u.def.hp} hit points` : "Out of sight";
      does!.textContent = [now, lead && (lead === "you" ? "Follows you" : `${lead} leads it`)].filter(Boolean).join(". ");
      if ([...orders!.children].map((e) => e.textContent).join("\n") !== list.join("\n")) orders!.replaceChildren(...list.map((t) => el("li", { textContent: t })));
    } else {
      const [title, chips] = this.fill("info", `${[...kinds.keys()].join()} ${color}`, () => [el("h3"), el("div", { className: "chips" }, ...[...kinds.keys()].map((id) => el("button", { title: `Only ${DEFS[id].name}`, onclick: () => ctl.select(ctl.selection.filter((s) => type(s).id === id).map((s) => s.id)) }, el("img", { src: iconUrl(id, color), alt: DEFS[id].name }), el("span"))))]);
      title!.textContent = `${sel.length} selected`;
      [...kinds.values()].forEach((n, i) => { chips!.children[i]!.lastElementChild!.textContent = String(n); });
    }

    const mobile = mine ? sel.filter((s) => s.def.cls !== "building") : [], cmds = mobile.length ? CMDS.filter((c) => c.ok(mobile)) : mine && factories(sel, ctl.me).length ? CMDS.filter((c) => c.mode === "patrol") : [];
    const buttons = this.fill("cmds", cmds.map((c) => c.mode).join(), () => cmds.map((c) => el("button", { className: c.touch ? "for-touch" : "", onclick: () => (c.mode === "stop" ? ctl.stop() : ctl.setMode(c.mode)) }, el("kbd", { textContent: c.key }), c.label)));
    cmds.forEach((c, i) => buttons[i]!.classList.toggle("on", ctl.mode === c.mode));

    const items = this.fill("build", options.map((c) => c.def + c.key).join(), () => [
      ...options.map(({ def: id, key }) => {
        const d = DEFS[id];
        // a finger has no second button: it takes one away by lying on it for a while
        let timer: ReturnType<typeof setTimeout> | undefined, held = false;
        const lift = () => clearTimeout(timer);
        const b: HTMLElement = el("button", {
          title: `${d.from ? "Upgrade to " : ""}${d.name}: ${d.role}\n${d.metal} metal, ${d.energy} energy, ${d.hp} hit points${d.weapon ? `, range ${d.weapon.range}` : ""}${d.from ? `\n${DEFS[d.from].cls !== "building" ? "It goes on with all it does meanwhile. Builders who help it work on the upgrade while it builds nothing" : DEFS[d.from].build ? "The factory makes nothing meanwhile" : DEFS[d.from].radar ? "It goes on scanning meanwhile" : DEFS[d.from].weapon ? "It goes on shooting meanwhile" : "It goes on mining meanwhile"}. Two-finger click to cancel and get back what it has cost, as far as there is room for it` : fac ? "\nClick to add, Shift for five, two-finger click to remove" : ""}`,
          onpointerdown: (e: PointerEvent) => { lift(); held = false; if (queued(id) && isFinger(e)) timer = setTimeout(() => { held = true; if ($("build").contains(b)) ctl.queueUnit(id, -1); }, HOLD * 1000); },
          onpointerup: lift, onpointercancel: lift, onpointerleave: lift,
          onclick: (e: MouseEvent) => { if (held) held = false; else if (queued(id)) ctl.queueUnit(id, e.shiftKey ? 5 : 1); else ctl.startPlace(id); },
          oncontextmenu: (e: MouseEvent) => { e.preventDefault(); if (queued(id) && !isFinger(e as PointerEvent)) ctl.queueUnit(id, e.shiftKey ? -5 : -1); },
        }, ...(key ? [el("kbd", { textContent: key.toUpperCase() })] : []), el("img", { src: iconUrl(id, TEAM[ctl.me]!), alt: "" }), d.from ? "Upgrade" : d.name, el("small", { textContent: `${num(d.metal)} · ${num(d.energy)}` }), el("span", { className: "q" }));
        return b;
      }),
      ...(fac?.def.build ? [el("button")] : []),
    ]);
    options.forEach(({ def: id }, i) => {
      const b = items[i]!, n = queued(id) ? q(id) : 0;
      b.classList.toggle("on", p?.def === id);
      b.classList.toggle("poor", pl!.metal < DEFS[id].metal * 0.25);
      b.lastElementChild!.textContent = n ? String(n) : "";
    });
    // Repeat alone is a new button when it says something else, so that a slow click never does the opposite
    const again = !!fac?.repeat, says = again ? "Repeating the queue" : "Repeat the queue", rep = items[options.length];
    if (rep && rep.textContent !== says) rep.replaceWith(el("button", { className: again ? "rep on" : "rep", textContent: says, onclick: () => { for (const s of factories(ctl.selection, ctl.me)) sim.issue(ctl.me, { c: "repeat", factory: s.id, on: !again }); } }));
  }

  /**
   * The elements in a part of the panel. They are made anew only when the part gets other things to show: a click
   * on a button that is replaced before the finger lifts is lost. What changes in a match is filled in afterwards.
   */
  private fill(id: string, what: string, make: () => HTMLElement[]): Element[] {
    if (this.filled.get(id) !== what) { this.filled.set(id, what); $(id).replaceChildren(...make()); }
    return [...$(id).children];
  }

  private news(): void {
    const v = this.ctl.eyes;
    if (v < 0) return;
    const list = this.sim.players[v]!.news.filter((n) => n.tick > this.newsAt);
    this.newsAt = this.sim.tick;
    for (const n of list) {
      if (n.kind === "wave") this.toast(n.text, n, "wave");
      if (!n.def) continue;
      const d = DEFS[n.def], base = d.cls === "building" || isCommander(d) || isEngineer(d);
      let text = "", good = false;
      if (n.kind === "attacked" && base) text = `${d.name} under attack`;
      else if (n.kind === "lost" && base) text = `${d.name} lost`;
      else if (n.kind === "built" && (d.size >= 5 || isCommander(d))) { text = `${d.name} finished`; good = true; }
      if (!text || this.sim.tick - (this.lastToast.get(text) ?? -999) < 100) continue;
      this.lastToast.set(text, this.sim.tick);
      this.toast(text, n, good ? "good" : "");
    }
  }
  private toast(text: string, at: { x: number; z: number }, className: string): void {
    const b = el("button", { className, textContent: text, title: "Go there", onclick: () => this.scene.cam.flyTo(at.x, at.z, Math.min(this.scene.cam.goal, 520)) });
    $("toasts").append(b);
    while ($("toasts").children.length > 5) $("toasts").firstElementChild!.remove();
    setTimeout(() => b.remove(), 7000);
  }
}
