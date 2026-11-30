import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = new URL("../", import.meta.url);
const wrangler = fileURLToPath(new URL("node_modules/wrangler/bin/wrangler.js", root));
const sources = ["wikisource", "gutenberg"];

async function readCheckpoint(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return {}; throw error; }
}

async function filesFor(source) {
  const directory = new URL(".catalog/" + source + "/", root);
  try {
    const entries = await readdir(directory);
    return entries.filter((name) => /^\d{4}(?:-complete)?\.sql$/.test(name)).sort()
      .map((name) => ({ url: new URL(name, directory), label: source + "/" + name }));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    local: { type: "boolean" },
    remote: { type: "boolean" },
    source: { type: "string", default: "all" },
    "max-batches": { type: "string" },
    help: { type: "boolean" },
  } });
  if (values.help) {
    console.log("Usage: npm run catalog:load -- --local|--remote [--source all|wikisource|gutenberg] [--max-batches N]");
    return;
  }
  const remote = Boolean(values.remote);
  if (remote === Boolean(values.local)) throw new Error("Choose exactly one of --local and --remote.");
  if (values.source !== "all" && !sources.includes(values.source)) throw new Error("Choose all, wikisource, or gutenberg.");
  const max = Number(values["max-batches"] ?? (remote ? 2 : Infinity));
  if ((values["max-batches"] || remote) && (!Number.isSafeInteger(max) || max < 1)) {
    throw new Error("--max-batches must be a positive integer.");
  }
  const selected = values.source === "all" ? sources : [values.source];
  const groups = await Promise.all(selected.map(filesFor));
  const files = groups.flat();
  if (!files.length) throw new Error("No prepared catalog found. Run npm run catalog:sync first.");
  for (const [index, group] of groups.entries()) {
    if (!group.length) console.warn("No prepared files for " + selected[index] + ".");
  }

  let checkpoint;
  let completed = {};
  if (remote) {
    const config = await readFile(new URL("wrangler.jsonc", root), "utf8");
    const id = config.match(/"database_id"\s*:\s*"([\da-f-]+)"/i)?.[1];
    if (!id || id === "00000000-0000-0000-0000-000000000000") {
      throw new Error("Set the Cloudflare D1 database ID in wrangler.jsonc before using --remote.");
    }
    checkpoint = new URL(".catalog/load-" + id + ".json", root);
    completed = await readCheckpoint(checkpoint);
  }
  let applied = 0;
  for (const { url, label } of files) {
    const isMarker = label.endsWith("-complete.sql");
    const digest = createHash("sha256").update(await readFile(url)).digest("hex");
    if (completed[label] === digest) continue;
    if (!isMarker && applied >= max) {
      console.log("Paused before " + label + " after " + applied + " data batches. Re-run with your next available D1 daily write allowance.");
      return;
    }
    console.log("Applying " + label + (remote ? " to remote D1." : " to local D1."));
    const result = spawnSync(process.execPath, [
      wrangler, "d1", "execute", "DB", remote ? "--remote" : "--local", "--file", fileURLToPath(url), "--yes",
    ], { cwd: root, stdio: ["inherit", "pipe", "pipe"], encoding: "utf8" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      if (result.stdout) process.stderr.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      throw new Error("Failed to apply " + label + ". Re-run to retry.");
    }
    if (!isMarker) applied++;
    if (checkpoint) {
      completed[label] = digest;
      const temporary = new URL(checkpoint + ".tmp");
      await writeFile(temporary, JSON.stringify(completed, null, 2) + "\n");
      await rename(temporary, checkpoint);
    }
  }
  console.log("All available selected catalog changes are loaded.");
}

try { await main(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
