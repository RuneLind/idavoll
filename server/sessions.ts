import type { Session } from "./providers.ts";

/** Room for the models of two matches, with a leader and three generals on each side. */
const MOST = 16;
/** ms since it was used, from when a conversation may be ended to make room for another, and from when it is ended anyway */
const SPARE = 60_000, IDLE = 5 * 60_000;
export const FULL = `This server already has ${MOST} conversations with models, and all of them are in use. End another match, or wait a minute.`;

/** The conversations with models. */
export class Sessions {
  private all = new Map<string, { s: Session; used: number; busy: boolean }>();
  /** @param now the time in ms */
  constructor(private now: () => number = Date.now) {}

  /** Begins one, and gives back its id. Null: it is full, and all have been used within the last minute. */
  open(begin: () => Session): string | null {
    const [oldest] = this.unused(SPARE).sort((a, b) => a.used - b.used), full = this.all.size >= MOST;
    if (full && !oldest) return null;
    const id = crypto.randomUUID(), s = begin(); // when that throws, nobody has lost a conversation for it
    if (full) this.drop(oldest!.id);
    this.all.set(id, { s, used: this.now(), busy: false });
    return id;
  }
  get(id: string): { readonly busy: boolean } | undefined { return this.all.get(id); }
  /** Asks the model, and holds on to the conversation meanwhile. */
  async turn(id: string, report: string): ReturnType<Session["turn"]> {
    const e = this.all.get(id)!;
    e.busy = true;
    try { return await e.s.turn(report); } finally { e.busy = false; e.used = this.now(); }
  }
  /** Ends those that nobody has used for long. */
  tidy(): void { for (const { id } of this.unused(IDLE)) this.drop(id); }
  drop(id: string): void { this.all.get(id)?.s.close(); this.all.delete(id); }
  close(): void { for (const id of [...this.all.keys()]) this.drop(id); }
  private unused(ms: number) { return [...this.all].flatMap(([id, { used, busy }]) => (!busy && this.now() - used > ms ? [{ id, used }] : [])); }
}
