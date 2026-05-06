import type { NextConfig } from "next";

const appBasePath = (process.env.NEXT_PUBLIC_APP_BASE_PATH ?? "").replace(/\/$/, "");

const nextConfig: NextConfig = {
  ...(appBasePath ? { basePath: appBasePath } : {}),
  turbopack: {
    root: process.cwd()
  },
  images: {
    unoptimized: true
  }
};

export default nextConfig;
