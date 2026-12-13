// Post-build step: inject the list of built files and a build id into dist/sw.js
import { readdirSync, statSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createHash } from "node:crypto";

const dist = new URL("../dist/", import.meta.url).pathname;
// Cloudflare-only config, not needed elsewhere
if (existsSync(join(dist, "_headers"))) rmSync(join(dist, "_headers"));

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else {
      const rel = relative(dist, p).split(sep).join("/");
      if (rel !== "sw.js" && !rel.endsWith("og-image.png")) files.push(rel);
    }
  }
})(dist);
files.sort();

const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join(dist, f)));
const buildId = hash.digest("hex").slice(0, 12);

const urls = files.map((f) => f.split("/").map(encodeURIComponent).join("/"));
const swPath = join(dist, "sw.js");
let sw = readFileSync(swPath, "utf8");
sw = sw
  .replace('const BUILD_ID = "dev";', `const BUILD_ID = ${JSON.stringify(buildId)};`)
  .replace("const PRECACHE_URLS = [];", `const PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};`);
writeFileSync(swPath, sw);
console.log(`sw.js: ${files.length} files precached, build ${buildId}`);
