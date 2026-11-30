import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

async function filesUnder(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const branches = await Promise.all(entries.map((entry) => {
    const path = join(dir, entry.name).replaceAll("\\", "/");
    return entry.isDirectory() ? filesUnder(path) : [path];
  }));
  return branches.flat();
}

async function optionalFiles(dir) {
  try { return await filesUnder(dir); }
  catch (error) { if (error.code === "ENOENT") return []; throw error; }
}

const assets = [
  "out/icon.png",
  ...(await filesUnder("out/_next/static")).filter((path) => /\.(?:js|css|woff2)$/.test(path)),
  ...(await optionalFiles("out/fonts")).filter((path) => path.endsWith(".woff2")),
  ...(await optionalFiles("out/covers")).filter((path) => path.endsWith(".webp")),
].sort().map((path) => "/" + path.slice("out/".length));
const template = await readFile("scripts/service-worker.txt", "utf8");
const html = await readFile("out/index.html");
const revision = createHash("sha256").update(template).update(html).update(JSON.stringify(assets));
for (const asset of assets.filter((path) => !path.startsWith("/_next/"))) {
  revision.update(await readFile("out" + asset));
}
const key = revision.digest("hex").slice(0, 14);
const worker = template
  .replace("__SHELL_CACHE__", JSON.stringify("bookshelf-shell-" + key))
  .replace("__SHELL_ASSETS__", JSON.stringify(["/", ...assets]));
await writeFile("out/sw.js", worker);
console.log("Prepared offline shell with " + (assets.length + 1) + " precached files.");
