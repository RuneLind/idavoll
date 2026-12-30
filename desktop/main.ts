import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { serverEnv, whyNot } from "./env.ts";

/** Always the same one: the page's settings are kept by address. Not that of `bun start`, so that both can run. */
const PORT = 4748, HOME = `http://127.0.0.1:${PORT}`;
/** ms to wait for the last piece of a recording, and for the server to stop */
const LAST_PIECE = 5000, STOP = 3000;

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
let win: BrowserWindow | undefined, server: ChildProcess | undefined, leaving = false;

/** Starts the packed server, and waits until it listens. */
function serve(): Promise<void> {
  const p = (server = spawn(join(process.resourcesPath, "idavoll-server"), { env: serverEnv(process.env, homedir(), app.getPath("userData"), PORT), stdio: ["pipe", "pipe", "pipe"] }));
  let said = "";
  p.stderr!.on("data", (b: Buffer) => (said = (said + b).slice(-1500)));
  p.stdin!.on("error", () => {}); // it can be gone when we let go of it
  return new Promise((ok, no) => {
    p.stdout!.on("data", (b: Buffer) => { if (String(b).includes("Idavoll: http")) ok(); });
    p.on("error", no);
    p.on("close", (code) => { // when all it said is here too
      no(new Error(whyNot(said, PORT, code)));
      if (win && !leaving) void dialog.showMessageBox(win, { type: "warning", message: "The game's server has stopped", detail: "You can play on against the script. Models and recordings are back when you open Idavoll again." });
    });
  });
}

/** Pieces of recordings that are on their way to the server. */
const sending = new Set<number>();
function watchRecordings(): void {
  const { webRequest } = session.defaultSession, filter = { urls: [`${HOME}/api/recording?*`] };
  webRequest.onBeforeRequest(filter, (d, go) => { sending.add(d.id); go({}); });
  webRequest.onCompleted(filter, (d) => sending.delete(d.id));
  webRequest.onErrorOccurred(filter, (d) => sending.delete(d.id));
}

/** The page sends the last piece of a recording as it goes away, so it goes first, and the server after that. */
async function leave(): Promise<void> {
  if (leaving) return;
  leaving = true;
  await win?.loadURL("about:blank").catch(() => {});
  await sleep(100);
  for (const until = Date.now() + LAST_PIECE; sending.size && Date.now() < until; ) await sleep(20);
  const p = server;
  if (p && p.exitCode === null && p.signalCode === null) {
    const gone = new Promise((ok) => p.once("exit", ok));
    p.stdin!.end();
    await Promise.race([gone, sleep(STOP)]);
    p.kill("SIGKILL");
  }
  app.exit();
}

/** Without ⌘W and ⌘R, which would end a match. */
function menu(): Menu {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    { role: "editMenu" },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }] },
  ]);
}

function open(): void {
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, show: false, title: "Idavoll", backgroundColor: "#0c1115", webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const { webContents } = win, ours = (url: string) => URL.canParse(url) && new URL(url).origin === HOME;
  webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) void shell.openExternal(url); return { action: "deny" }; });
  webContents.on("will-navigate", (e) => { if (!ours(e.url)) e.preventDefault(); });
  win.on("close", (e) => { if (!leaving) { e.preventDefault(); void leave(); } });
  win.once("ready-to-show", () => { win!.maximize(); win!.show(); });
  void win.loadURL(HOME);
}

if (!app.requestSingleInstanceLock()) app.exit();
else {
  app.on("second-instance", () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
  app.on("before-quit", (e) => { if (!leaving) { e.preventDefault(); void leave(); } });
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(menu());
    const allowed = new Set(["fullscreen", "keyboardLock", "clipboard-sanitized-write"]);
    session.defaultSession.setPermissionRequestHandler((_, what, answer) => answer(allowed.has(what)));
    watchRecordings();
    try { await serve(); } catch (e) { dialog.showErrorBox("Idavoll could not start", e instanceof Error ? e.message : String(e)); return leave(); }
    open();
  });
}
