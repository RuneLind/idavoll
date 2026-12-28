import { writing, type Controls } from "../input/controls.ts";
import { $ } from "./hud.ts";

/** Milliseconds from the end of a match until it is counted, and that nobody must have written for before the last screen comes. */
const COUNT = 2600, LEFT = 1000;

/** When a match that is over is counted, and when its last screen opens: that would take the keys from somebody who writes, and the tap that leaves the field could press a button of it. */
export class Ending {
  private from: number | undefined;
  private wrote = -Infinity;
  private counted = false;
  private done = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private ctl: Pick<Controls, "done" | "letGo">, private count: () => void) {}

  /** Call in every frame once the match is over. */
  look(now = performance.now()): void {
    if (this.done) return;
    if (this.from === undefined) { this.from = now; this.timer = setTimeout(() => this.look(), COUNT + 10); } // a page that is hidden has no frames, and counts it all the same
    if (writing()) this.wrote = now;
    if (now - this.from < COUNT) return;
    if (!this.counted) { this.counted = true; this.ctl.done(); this.count(); }
    if (now - this.wrote < LEFT) return;
    this.done = true;
    this.ctl.letGo(); // what has been held down since then would go on under it
    for (const id of ["controls", "tree"]) $<HTMLDialogElement>(id).close(); // or it would lie under this one, and Esc would close it first
    const end = $<HTMLDialogElement>("end");
    end.showModal(); end.focus(); // else some browsers give it to the first button, and an Enter or a space that comes just now would press that
  }
  /** Somebody has left the match. */
  close(): void { this.done = true; clearTimeout(this.timer); }
}
