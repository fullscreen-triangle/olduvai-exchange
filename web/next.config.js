// Cesium's built files are served from public/cesium, copied there from the package once per
// version. Done here so a build and a development server both have them, however started.
require("./scripts/copy-cesium.js")();

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // ⭐ The finance pages and the payments placeholder became one workbench; their addresses
  // lead to its views.
  async redirects() {
    return [
      { source: "/dashboard/costs", destination: "/dashboard/finance?view=lot", permanent: false },
      { source: "/dashboard/places", destination: "/dashboard/finance?view=places", permanent: false },
      { source: "/dashboard/receipts", destination: "/dashboard/finance?view=receipts", permanent: false },
      { source: "/dashboard/conventions", destination: "/dashboard/finance?view=conventions", permanent: false },
      // Payments are taken by dcat-ap-plus-finance, in the workbench's sale view.
      { source: "/dashboard/payments", destination: "/dashboard/finance?view=sale", permanent: false },
    ];
  },
}

module.exports = nextConfig
