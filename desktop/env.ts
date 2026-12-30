import { join } from "node:path";

/** Where `claude` usually is. An app that is not started from a terminal gets only the folders of the system. */
const PLACES = [".local/bin", ".claude/local", ".bun/bin"], SHARED = ["/opt/homebrew/bin", "/usr/local/bin"];

/** What the app's server is started with. @param data the app's own folder */
export function serverEnv(env: NodeJS.ProcessEnv, home: string, data: string, port: number): NodeJS.ProcessEnv {
  const path = [...(env.PATH ?? "/usr/bin:/bin").split(":"), ...PLACES.map((p) => join(home, p)), ...SHARED];
  return { ...env, PATH: [...new Set(path)].join(":"), HOST: "127.0.0.1", PORT: String(port), RECORDINGS: env.RECORDINGS || join(data, "recordings"), STOP_WITH_STDIN: "1" };
}

/** Why the server did not start, for a person. @param said the end of what it wrote about it: Bun shows the packed code first, and then the error */
export function whyNot(said: string, port: number, code: number | null): string {
  if (said.includes("EADDRINUSE")) return `Something else on this Mac uses port ${port}. Close it, and open Idavoll again.`;
  return /^error: (.+)$/m.exec(said)?.[1] ?? `The game's server ended at once (${code ?? "stopped"}).`;
}
