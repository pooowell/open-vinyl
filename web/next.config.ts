import type { NextConfig } from "next";

// Cache Components off: the dashboard is per-developer and the landing page is small.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
