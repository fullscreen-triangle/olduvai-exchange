/**
 * The helicopter regions package, vendored as source into `helicopter/`.
 *
 * Shapes drawn on a map, labelled, measured on the WGS 84 ellipsoid, masked onto rasters and
 * laid over one another are helicopter's (the vision framework's) to implement; the exchange
 * mounts them, as it mounts the other extensions (notes 54, 57). The files are copied byte for
 * byte, and `regions.test.mjs` checks each one against the SHA-256 recorded here.
 *
 * `commit` is the helicopter commit the files were copied from (branch `reorganise-root`). A pass
 * says each file is the one recorded here; the commit says where to find it in helicopter.
 */
export const BUILD = Object.freeze({
  repository: "fullscreen-triangle/helicopter",
  path: "typescript/regions/src",
  commit: "36dbaad831fad6858e8c4f8da58f2ad876623623",
  copied: "2026-12-30",
  sha256: Object.freeze({
    "geodesy.js": "0fd75146e0de52b46f3fd14b285e72983b789a69ef51cc79c24609dcb29ec294",
    "index.js": "f7b024c7a22b23605cc9cc30a66bb3410ea952077e6afd67c7f74ab468f5c2c8",
    "inside.js": "015030a845a8dec0280a1d75f6ae95a228b42c7f306e4f769d3caf9a7f3d9e70",
    "io.js": "5326806f7d2526c0d300057b9c363c3a36cdab5b2d89a2c1e6eb1d6544183e70",
    "overlay.js": "5f06c1d21411c681cd32bf36973896f451c5748a6832f29bac5ab61a96f92969",
    "shapes.js": "596774e66b8f8c3658d403c419e6212cacd9fa69f5a352cd8639f0e65ee41600",
  }),
});
