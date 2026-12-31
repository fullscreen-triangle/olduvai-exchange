// Which section and chart draws each template of the catalogue.
//
// The section pages (`src/components/science/sections/*.js`) say, on every `<Panel>`, which
// templates of the catalogue it draws (`n={[…]}`), its title and its kind of chart. This
// reads those and writes `src/lib/science/drawn.js`, so the catalogue page can point each
// template at the charts that draw it. Run from `web/`: `node scripts/drawn-index.mjs`.
// With `--check` it writes nothing and exits 1 if the file is out of date (a test runs that).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "src/components/science/sections");
const out = path.join(root, "src/lib/science/drawn.js");

/** Charts the Cesium page draws; it has no `<Panel>` to read them from. */
const ELSEWHERE = [
  { n: 21, section: "orbits", title: "The satellites on their orbits, on a globe", kind: "globe in time" },
  { n: 40, section: "orbits", title: "Satellites and a ground object moving on one clock", kind: "globe in time" },
  { n: 145, section: "orbits", title: "A ground object on its path: stated, drawn or recorded", kind: "globe in time" },
  { n: 24, section: "orbits", title: "A line of sight while a satellite is above the object's horizon", kind: "globe in time" },
];

export function build() {
  const rows = [...ELSEWHERE];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort()) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    const section = file.replace(/\.js$/, "").toLowerCase();
    const re = /<Panel\s+(?:key=\{[^}]*\}\s+)?title=(?:"([^"]*)"|\{`([^`]*)`\})\s+kind="([^"]*)"\s+n=\{\[([^\]]*)\]\}/g;
    for (const m of text.matchAll(re)) {
      const title = (m[1] ?? m[2].replace(/\$\{[^}]*\}/g, "…")).trim();
      for (const n of m[4].split(",").map((x) => Number(x.trim())).filter(Number.isInteger)) rows.push({ n, section, title, kind: m[3] });
    }
  }
  rows.sort((a, b) => a.n - b.n || a.section.localeCompare(b.section) || a.title.localeCompare(b.title));
  const lines = rows.map((r) => `  { n: ${r.n}, section: ${JSON.stringify(r.section)}, title: ${JSON.stringify(r.title)}, kind: ${JSON.stringify(r.kind)} },`);
  return `/**\n * Which section and chart draws each template of the catalogue.\n *\n * ⚠️ Written by \`web/scripts/drawn-index.mjs\` from the section pages' panels. Do not edit:\n * change a panel's \`n\` and run the script. A test fails when this file is out of date.\n */\nexport const DRAWN = Object.freeze([\n${lines.join("\n")}\n]);\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = build();
  if (process.argv.includes("--check")) {
    const has = fs.existsSync(out) ? fs.readFileSync(out, "utf8").replace(/\r\n/g, "\n") : "";
    if (has !== text) {
      console.error("src/lib/science/drawn.js is out of date: run `node scripts/drawn-index.mjs`");
      process.exit(1);
    }
  } else {
    fs.writeFileSync(out, text);
    console.log(`${text.split("\n").length - 9} charts written`);
  }
}
