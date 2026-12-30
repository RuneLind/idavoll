/** What the box after a crash needs to know and do. */
export interface Around {
  /** Shows the box. @param menu if the menu can come back */
  ask(menu: boolean): Promise<"menu" | "quit">;
  /** Loads the menu. It fails when nothing answers, and mostly also when the page crashes on the way. */
  load(): Promise<unknown>;
  leave(): unknown;
  readonly served: boolean;
  readonly leaving: boolean;
}

/** The box after a crash: one at a time, until the menu is back or the app leaves. */
export class Crash {
  /** From the crash until then */
  open = false;
  private again = () => {};
  constructor(private a: Around) {}

  /** The page is gone. */
  async gone(): Promise<void> {
    const { a } = this;
    if (this.open) return this.again();
    this.open = true;
    try {
      while (!a.leaving) {
        const answer = await a.ask(a.served);
        if (a.leaving) return;
        if (answer === "quit") return void a.leave();
        // a crash on the way back is told by `gone`, by the load, or by both
        const back = await Promise.race([a.load().then(() => true, () => false), new Promise<boolean>((ok) => (this.again = () => ok(false)))]);
        if (back && a.served) return;
      }
    } finally { this.open = false; }
  }
}
