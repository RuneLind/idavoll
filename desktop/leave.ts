import type { ChildProcess } from "node:child_process";

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/**
 * The way out: the page goes first, as it sends the last piece of a recording when it closes, and then the server.
 * @param page takes the page away @param sending pieces that are on their way
 * @param most ms for the page and its last piece together, and then for the server to stop
 */
export async function leaveInOrder(page: () => Promise<unknown>, sending: { readonly size: number }, server: ChildProcess | undefined, most = { page: 5000, server: 3000 }): Promise<void> {
  const until = Date.now() + most.page;
  await Promise.race([page().catch(() => {}), sleep(most.page)]); // a page that hangs never goes
  await sleep(100);
  for (; sending.size && Date.now() < until; ) await sleep(20);
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const gone = new Promise((ok) => server.once("exit", ok));
  server.stdin!.end();
  await Promise.race([gone, sleep(most.server)]);
  server.kill("SIGKILL");
}
