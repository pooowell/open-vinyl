import type { NextConfig } from "next";

// Cache Components is off: nearly every page is per-user (session cookie + database), so the
// static-shell model adds Suspense ceremony for little gain. Pages that read cookies render
// dynamically, as in the "previous model" guide (node_modules/next/dist/docs/01-app/02-guides/
// caching-without-cache-components.md).
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
