// Makes Idavoll.app for this Mac: Electron, the page and the server packed into one program, and an icon.
//   bun run desktop          then open desktop/out/Idavoll-darwin-arm64/Idavoll.app
import { packager } from "@electron/packager";
import { $ } from "bun";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (process.platform !== "darwin") throw new Error("only tried on a Mac");
const root = join(import.meta.dir, ".."), { version, devDependencies } = await Bun.file(join(root, "package.json")).json();
const work = mkdtempSync(join(tmpdir(), "idavoll-desktop-")), source = join(work, "app"), server = join(work, "idavoll-server"), icons = join(work, "idavoll.iconset"), licenses = join(work, "licenses.txt");
for (const d of [source, icons]) mkdirSync(d);

/** The symbol of the page's tab, on the rounded square that a Mac's icons have. */
async function icon(): Promise<string> {
  const symbol = /<path.*(?=<\/svg>)/.exec(readFileSync(join(root, "index.html"), "utf8").split("\n").find((l) => l.includes('rel="icon"')) ?? "")?.[0];
  if (!symbol) throw new Error("index.html has no icon");
  const svg = join(work, "icon.svg"), large = join(work, "icon.png");
  await Bun.write(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect x="100" y="100" width="824" height="824" rx="185" fill="#1b242c"/><g transform="translate(192 192) scale(20)">${decodeURIComponent(symbol)}</g></svg>`);
  await $`sips -s format png ${svg} --out ${large}`.quiet();
  for (const s of [16, 32, 128, 256, 512]) for (const k of [1, 2]) await $`sips -z ${s * k} ${s * k} ${large} --out ${join(icons, `icon_${s}x${s}${k > 1 ? "@2x" : ""}.png`)}`.quiet();
  await $`iconutil -c icns ${icons} -o ${join(work, "idavoll.icns")}`;
  return join(work, "idavoll.icns");
}

try {
  await $`${process.execPath} build --compile --minify server/index.ts --outfile ${server}`.cwd(root).quiet();
  await Bun.write(licenses, ["three", "@fontsource/barlow-condensed"].map((m) => readFileSync(join(root, "node_modules", m, "LICENSE"), "utf8")).join("\n"));
  const main = await Bun.build({ entrypoints: [join(import.meta.dir, "main.ts")], outdir: source, target: "node", format: "cjs", external: ["electron"], naming: "main.cjs" });
  if (!main.success) throw new AggregateError(main.logs);
  await Bun.write(join(source, "package.json"), JSON.stringify({ name: "idavoll", productName: "Idavoll", version, main: "main.cjs" }));
  const [out] = await packager({
    dir: source, name: "Idavoll", appBundleId: "io.github.runelind.idavoll", appCategoryType: "public.app-category.strategy-games", appVersion: version,
    electronVersion: devDependencies.electron, platform: "darwin", arch: process.arch === "arm64" ? "arm64" : "x64", out: join(import.meta.dir, "out"), overwrite: true, quiet: true,
    icon: await icon(), extraResource: [server, licenses], prune: false,
  });
  const made = join(out!, "Idavoll.app");
  await $`codesign --force --deep --sign - ${made}`.quiet(); // for this Mac only: what is given to others needs a real signature
  console.log(made);
} finally { rmSync(work, { recursive: true, force: true }); }
