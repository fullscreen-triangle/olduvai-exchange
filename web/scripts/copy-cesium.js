/**
 * Put Cesium's built files where the site serves them: `public/cesium/`.
 *
 * Cesium is not bundled into the pages. It is some megabytes of script with workers, images
 * and styles it fetches by address at run time, so its own built folder is served as it is
 * and loaded only when a reader opens the time scene (`src/lib/cesium/load.js`).
 *
 * This runs when Next reads its configuration, for a build and for development alike, so no
 * build command has to remember it. It copies once per Cesium version (the version is
 * written beside the copy) and does nothing when the package is not installed: the scene
 * then says its files are not on this server.
 *
 * ⚠️ `public/cesium/` is not committed. It is a copy of a dependency, made at build time.
 */
const fs = require("fs");
const path = require("path");

module.exports = function copyCesium() {
  const root = path.join(__dirname, "..");
  let pkg;
  try {
    pkg = require.resolve("cesium/package.json", { paths: [root] });
  } catch {
    return { copied: false, why: "cesium is not installed" };
  }
  const version = JSON.parse(fs.readFileSync(pkg, "utf8")).version;
  const from = path.join(path.dirname(pkg), "Build", "Cesium");
  const to = path.join(root, "public", "cesium");
  const mark = path.join(to, ".version");
  try {
    if (fs.readFileSync(mark, "utf8") === version) return { copied: false, version, why: "already there" };
  } catch {
    // not copied yet
  }
  if (!fs.existsSync(from)) return { copied: false, why: "cesium has no built folder" };
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  fs.writeFileSync(mark, version);
  return { copied: true, version };
};
