// Generates levelN/index.html for every level from tools/levels.json.
// Cache-busting is automatic: each ?v= is a hash of that file's content, so
// there are no version numbers to bump by hand. After editing ANY level or
// shared js/css file, just run:   node tools/build-levels.mjs
// (Add --check to verify the committed pages are up to date without writing.)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/levels.json"), "utf8"));
const check = process.argv.includes("--check");

const hashCache = new Map();
function ver(file) { // file relative to ROOT
  if (!hashCache.has(file)) {
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) throw new Error("missing file referenced by a level page: " + file);
    const text = fs.readFileSync(abs, "utf8").replace(/\r/g, ""); // same hash on any line-ending setup
    hashCache.set(file, crypto.createHash("sha1").update(text).digest("hex").slice(0, 8));
  }
  return hashCache.get(file);
}

function page(n, lv) {
  const dir = `level${n}`;
  const shared = [...cfg.baseModules, ...(lv.modules || []), ...cfg.tailModules];
  const scripts = [
    ...shared.map((m) => ({ src: `../shared/${m}.js`, file: `shared/${m}.js` })),
    ...["maze-data", "audio", "game"].map((m) => ({ src: `${m}.js`, file: `${dir}/${m}.js` })),
  ].map((s) => `  <script src="${s.src}?v=${ver(s.file)}"></script>`).join("\n");
  const width = lv.canvasWidth || cfg.defaultCanvasWidth;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${lv.title}</title>
<link rel="stylesheet" href="../shared/level.css?v=${ver("shared/level.css")}" />
<style>
  :root { --canvas-h: ${cfg.canvasHeightVmin[width] || cfg.canvasHeightVmin[cfg.defaultCanvasWidth]}; }
  #levelsLink {
    position: absolute; top: 14px; left: 14px; z-index: 5;
    color: rgba(255,255,255,0.35); font: 13px system-ui, sans-serif; text-decoration: none;
  }
  #levelsLink:hover { color: rgba(255,255,255,0.7); }
</style>
</head>
<body>
  <div id="app">
    <a href="../levels.html" id="levelsLink">&larr; Trials</a>
    <canvas id="game" width="${width}" height="${cfg.canvasHeight}"></canvas>

    <div id="stickZone">
      <div id="stickBase"><div id="stickKnob"></div></div>
    </div>

    <div id="winPanel" class="hidden">
      <h2>You escaped.</h2>
      <button id="restartBtn">Play again</button>
      <button id="nextLevelBtn">Next Trial</button>
    </div>
  </div>

${scripts}
</body>
</html>
`;
}

let changed = 0;
for (const [n, lv] of Object.entries(cfg.levels)) {
  const out = path.join(ROOT, `level${n}/index.html`);
  const html = page(n, lv);
  const cur = fs.existsSync(out) ? fs.readFileSync(out, "utf8").replace(/\r/g, "") : null;
  if (cur !== html) { changed++; if (!check) fs.writeFileSync(out, html); else console.log("out of date:", out); }
}
console.log(check ? `${changed} page(s) out of date` : `wrote ${changed} page(s), ${Object.keys(cfg.levels).length} levels`);
process.exit(check && changed ? 1 : 0);
