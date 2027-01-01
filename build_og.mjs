// Draws public/og.png, the picture shown when the scorecard is shared, from
// Marathon's filed figures. Run by hand after a new report year posts:
//   node build_og.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { LAYOUTS } from "./src/chartLayouts.js";
import { snapshot } from "./src/scorecard.js";

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const { districts } = JSON.parse(readFileSync("public/data/counties/marathon.json", "utf8"));
const filed = districts.map(snapshot).filter((s) => s.status === "active" && s.fin);
const years = new Set(filed.map((s) => s.fin.year));
if (years.size !== 1) throw new Error(`active districts' latest reports span ${[...years]}`);

const WIDTH = 1040;
const { marks, zero, floor } = LAYOUTS.skyline(filed, [filed], WIDTH);
const fill = { ahead: "#3a867c", short: "#a34a28" };
const bars = marks.map(({ snap, left, top, w, h, rx }) => {
  if (!fill[snap.verdict]) throw new Error(`${snap.id} is ${snap.verdict}`);
  return `<rect x="${left}" y="${top}" width="${w}" height="${h}" rx="${rx}" fill="${fill[snap.verdict]}"/>`;
}).join("");
const badge = readFileSync("src/wpr-badge.png").toString("base64");

const html = `<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,600&family=Public+Sans:wght@500;700&display=block" rel="stylesheet">
<style>
  body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #f6f2e9; color: #22302d; font: 500 25px/1.35 "Public Sans"; }
  header { display: flex; align-items: center; gap: 28px; margin: 34px 56px 0; padding-bottom: 22px; border-bottom: 6px solid; box-shadow: 0 4px 0 #f6f2e9, 0 6px 0; }
  img { width: 128px; border-radius: 50%; }
  h1 { margin: 0; font: 600 92px/1 "Newsreader"; letter-spacing: -0.01em; }
  p { margin: 26px 56px 0; }
  svg { position: absolute; left: 56px; bottom: 22px; }
  b { position: absolute; }
</style>
<header><img src="data:image/png;base64,${badge}"><h1>The TIF Scorecard</h1></header>
<p>Marathon County's ${filed.length} active tax increment districts, by their own ${[...years][0]} reports</p>
<svg width="1088" height="345" viewBox="0 22 ${WIDTH} ${floor - 18}" preserveAspectRatio="none">
  <rect y="${zero}" width="${WIDTH}" height="${floor - zero}" fill="#a34a28" fill-opacity="0.09"/>${bars}
  <path d="M0 ${zero}H${WIDTH}" stroke="#22302d" stroke-width="4"/>
</svg>
<b style="right: 56px; top: 262px">Ahead</b><b style="left: 68px; bottom: 30px">Short</b>`;
const dir = mkdtempSync(join(tmpdir(), "og-"));
writeFileSync(join(dir, "og.html"), html);
execFileSync(EDGE, ["--headless=new", `--user-data-dir=${join(dir, "profile")}`, "--hide-scrollbars",
  "--window-size=1200,630", "--force-device-scale-factor=1", "--virtual-time-budget=8000",
  `--screenshot=${resolve("public/og.png")}`, pathToFileURL(join(dir, "og.html")).href]);
